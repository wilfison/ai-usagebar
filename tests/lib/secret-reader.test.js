import system from 'system';

import {SecretReader} from '../../lib/secret-reader.js';
import {describe, it, assertEqual, summary} from '../_assert.js';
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
        runSync(reader.migrate());
        assertEqual(reader.view().get_string('zai-api-key'), 'sk-plain');
        runSync(reader.load());
        assertEqual(reader.isLockedFor('zai'), false);
        assertEqual(state.reads, 1);
        reader.destroy();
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
