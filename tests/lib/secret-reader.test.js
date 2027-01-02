import system from 'system';

import {SecretReader} from '../../lib/secret-reader.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {runSync, testSettings, memSecretStore} from '../_harness.js';

function setup(store, {overrides = {}, env = {}} = {}) {
    const state = {reads: 0};
    const reader = new SecretReader({
        settings: testSettings({'keyring-secrets': ['zai-api-key'], ...overrides}),
        store,
        getenv: name => env[name] ?? null,
        onRead: () => state.reads++,
    });
    return {reader, state};
}

describe('SecretReader', () => {
    it('lays what the keyring holds over the settings', () => {
        const {reader, state} = setup(memSecretStore({values: {'zai-api-key': 'sk-ring'}}));
        assertEqual(reader.view().get_string('zai-api-key'), '');
        runSync(reader.load());
        assertEqual(reader.view().get_string('zai-api-key'), 'sk-ring');
        assertEqual(reader.isUnsettled, false);
        assertEqual(state.reads, 1);
    });

    it('a locked secret is unsettled and locks its vendor alone', () => {
        const {reader} = setup(memSecretStore({state: 'locked', values: {'zai-api-key': 'sk-ring'}}));
        runSync(reader.load());
        assertEqual(reader.isUnsettled, true);
        assertEqual(reader.isLockedFor('zai'), true);
        assertEqual(reader.isLockedFor('kimi'), false);
    });

    it('tells a listed secret it could not read from one the keyring has not', () => {
        const store = memSecretStore({state: 'locked', values: {'zai-api-key': 'sk-ring'}});
        const {reader} = setup(store, {overrides: {'keyring-secrets': ['zai-api-key', 'kimi-api-key']}});
        runSync(reader.load());
        assertEqual(reader.isUnread('zai-api-key'), true);
        assertEqual(reader.isUnread('grok-api-key'), false, 'not listed');
        store.state = 'ok';
        runSync(reader.load());
        assertEqual(reader.isUnread('zai-api-key'), false, 'read');
        assertEqual(reader.isUnread('kimi-api-key'), false, 'missing');
    });

    it('a listed secret is unread when the keyring fails as a whole', () => {
        const store = memSecretStore({values: {'zai-api-key': 'sk-ring'}});
        store.lookup = () => Promise.reject(new Error('no bus'));
        const {reader} = setup(store);
        runSync(reader.loadFirst());
        assertEqual(reader.isUnread('zai-api-key'), true);
        assertEqual(reader.isUnsettled, true, 'asked again');
    });

    it('an environment variable unlocks it', () => {
        const {reader} = setup(memSecretStore({state: 'locked', values: {'zai-api-key': 'sk-ring'}}),
            {overrides: {'zai-api-key-env': 'ZAI_KEY'}, env: {ZAI_KEY: 'sk-env'}});
        runSync(reader.load());
        assertEqual(reader.isLockedFor('zai'), false);
    });

    it('a value already read outlives a keyring that locks', () => {
        const store = memSecretStore({values: {'zai-api-key': 'sk-ring'}});
        const {reader} = setup(store);
        runSync(reader.load());
        store.state = 'locked';
        runSync(reader.load());
        assertEqual(reader.view().get_string('zai-api-key'), 'sk-ring');
        assertEqual(reader.isLockedFor('zai'), false);
        assertEqual(reader.isUnsettled, true);
    });

    it('without a keyring there is nothing to move or lock', () => {
        const {reader, state} = setup(null, {overrides: {'zai-api-key': 'sk-plain'}});
        runSync(reader.loadFirst());
        assertEqual(reader.view().get_string('zai-api-key'), 'sk-plain');
        assertEqual(reader.isLockedFor('zai'), false);
        assertEqual(state.reads, 1);
        reader.destroy();
    });

    it('a change during the first read is read by it; a later one by reload()', () => {
        const store = memSecretStore({values: {'zai-api-key': 'old'}});
        const {reader, state} = setup(store);
        const lookup = store.lookup;
        let early;
        store.lookup = async key => {
            const found = await lookup(key);
            if (!early) {
                store.values.set('zai-api-key', 'new');
                early = reader.reload();
            }
            return found;
        };
        runSync(reader.loadFirst());
        assertEqual(runSync(early), false);
        assertEqual(reader.view().get_string('zai-api-key'), 'new');
        assertEqual(state.reads, 2);
        assertEqual(runSync(reader.reload()), true);
        assertEqual(state.reads, 3);
    });

    it('settle() reads again only what was left unsettled', () => {
        const store = memSecretStore({state: 'locked', values: {'zai-api-key': 'sk-ring'}});
        const {reader, state} = setup(store);
        runSync(reader.load());
        store.state = 'ok';
        runSync(reader.settle());
        assertEqual(reader.view().get_string('zai-api-key'), 'sk-ring');
        runSync(reader.settle());
        assertEqual(state.reads, 2);
    });

    it('takeChanged() names the secrets with another value since the last call', () => {
        const store = memSecretStore({values: {'zai-api-key': 'sk-ring'}});
        const settings = testSettings({'keyring-secrets': ['zai-api-key']});
        const reader = new SecretReader({settings, store, getenv: () => null, onRead: () => {}});
        assertDeepEqual(reader.takeChanged(), [], 'not before the first read');
        runSync(reader.loadFirst());
        assertDeepEqual(reader.takeChanged(), [], 'the first read is the starting point');

        store.values.set('zai-api-key', 'sk-new');
        store.values.set('kimi-api-key', 'sk-kimi');
        settings.set_strv('keyring-secrets', ['zai-api-key', 'kimi-api-key']);
        const reading = reader.reload();
        runSync(Promise.all([reading, Promise.resolve().then(() => assertDeepEqual(reader.takeChanged(), [], 'not during a read'))]));
        assertDeepEqual(reader.takeChanged(), ['zai-api-key', 'kimi-api-key']);
        runSync(reader.reload());
        assertDeepEqual(reader.takeChanged(), [], 'the same values again');

        settings.set_strv('keyring-secrets', ['zai-api-key']);
        runSync(reader.reload());
        assertDeepEqual(reader.takeChanged(), ['kimi-api-key'], 'removed');

        settings.set_string('zai-api-key', 'sk-plain');
        assertDeepEqual(reader.takeChanged(), ['zai-api-key'], 'a plain-text one wins');
        reader.destroy();
        assertDeepEqual(reader.takeChanged(), []);
    });

    it('destroy() releases the keyring, and a read landing later changes nothing', () => {
        let released = false;
        const store = memSecretStore({values: {'zai-api-key': 'sk-ring'}});
        store.destroy = () => (released = true);
        const {reader, state} = setup(store);
        const pending = reader.load();
        reader.destroy();
        assertEqual(released, true);
        runSync(pending);
        runSync(reader.load());
        assertEqual(state.reads, 0);
    });
});

system.exit(summary());
