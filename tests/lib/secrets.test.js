import system from 'system';

import {secretKeys, isSecretKey, secretSettings, migrationPlan, migrateSecrets} from '../../lib/secrets.js';
import {readConfig} from '../../lib/config.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {testSettings, memSecretStore, runSync} from '../_harness.js';

describe('secretKeys', () => {
    it('every inline key, the management key and the custom extra headers', () =>
        assertDeepEqual([...secretKeys()].sort(), [
            'custom-api-key', 'custom-extra-headers', 'deepseek-api-key', 'kimi-api-key', 'minimax-api-key',
            'mistral-api-key', 'moonshot-api-key', 'ollama-api-key', 'openrouter-api-key',
            'openrouter-management-key', 'zai-api-key',
        ]));
    it('never an env var name or a non-secret key', () => {
        assertEqual(isSecretKey('zai-api-key-env'), false);
        assertEqual(isSecretKey('custom-auth-header'), false);
        assertEqual(isSecretKey('zai-api-key'), true);
    });
});

describe('secretSettings', () => {
    it('a keyring value fills an empty setting', () => {
        const cfg = readConfig(secretSettings(testSettings(), new Map([['zai-api-key', 'k']])));
        assertEqual(cfg.vendors.zai.apiKey, 'k');
    });
    it('a non-empty setting wins over the keyring', () => {
        const cfg = readConfig(secretSettings(testSettings({'zai-api-key': 'dconf'}), new Map([['zai-api-key', 'k']])));
        assertEqual(cfg.vendors.zai.apiKey, 'dconf');
    });
    it('the custom extra headers come from the keyring too', () => {
        const cfg = readConfig(secretSettings(testSettings(), new Map([['custom-extra-headers', '{"X-Team": "core"}']])));
        assertDeepEqual(cfg.vendors.custom.extraHeaders, {'X-Team': 'core'});
    });
    it('without keyring values the config is unchanged', () => {
        const s = testSettings({'kimi-api-key': 'x', 'refresh-interval': 600});
        assertDeepEqual(readConfig(secretSettings(s, new Map())), readConfig(s));
    });
    it('other keys and methods reach the real settings', () => {
        const s = secretSettings(testSettings({'refresh-interval': 600}), new Map([['refresh-interval', 'no']]));
        assertEqual(s.get_int('refresh-interval'), 600);
        assertDeepEqual(s.get_strv('panel-vendors'), []);
    });
});

describe('migrationPlan', () => {
    it('every secret with a value, and nothing else', () => {
        const values = {'zai-api-key': 'a', 'custom-extra-headers': '{"X": "y"}', 'zai-api-key-env': 'ZAI'};
        assertDeepEqual(migrationPlan(k => values[k] ?? ''), [['zai-api-key', 'a'], ['custom-extra-headers', '{"X": "y"}']]);
    });
});

describe('migrateSecrets', () => {
    const plain = () => testSettings({'zai-api-key': 'sk-zai', 'kimi-api-key': 'sk-kimi'});

    it('moves each secret into the keyring, lists it and clears the setting', () => {
        const settings = plain();
        const store = memSecretStore();
        assertDeepEqual(runSync(migrateSecrets(settings, store)), ['zai-api-key', 'kimi-api-key']);
        assertEqual(store.values.get('zai-api-key'), 'sk-zai');
        assertEqual(settings.get_string('zai-api-key'), '');
        assertDeepEqual(settings.get_strv('keyring-secrets'), ['zai-api-key', 'kimi-api-key']);
        assertEqual(readConfig(secretSettings(settings, store.values)).vendors.kimi.apiKey, 'sk-kimi');
    });

    for (const state of ['unavailable', 'locked']) {
        it(`a keyring that is ${state} leaves everything as it was`, () => {
            const settings = plain();
            const store = memSecretStore({state});
            assertDeepEqual(runSync(migrateSecrets(settings, store)), []);
            assertEqual(settings.get_string('zai-api-key'), 'sk-zai');
            assertDeepEqual(settings.get_strv('keyring-secrets'), []);
            assertDeepEqual(store.calls, []);
        });
    }

    it('one failed write keeps that secret and moves the others', () => {
        const settings = plain();
        const store = memSecretStore();
        store.failStore.add('zai-api-key');
        assertDeepEqual(runSync(migrateSecrets(settings, store)), ['kimi-api-key']);
        assertEqual(settings.get_string('zai-api-key'), 'sk-zai');
        assertEqual(settings.get_string('kimi-api-key'), '');
    });

    it('a read-back that differs keeps the setting', () => {
        const settings = plain();
        const store = memSecretStore();
        const lookup = store.lookup;
        store.lookup = async key => (key === 'zai-api-key' ? {state: 'ok', value: 'mangled'} : lookup(key));
        assertDeepEqual(runSync(migrateSecrets(settings, store)), ['kimi-api-key']);
        assertEqual(settings.get_string('zai-api-key'), 'sk-zai');
    });

    it('a second run changes nothing', () => {
        const settings = plain();
        const store = memSecretStore();
        runSync(migrateSecrets(settings, store));
        store.calls.length = 0;
        assertDeepEqual(runSync(migrateSecrets(settings, store)), []);
        assertDeepEqual(store.calls, []);
    });

    it('a value written again over a moved one replaces the keyring copy', () => {
        const settings = plain();
        const store = memSecretStore();
        runSync(migrateSecrets(settings, store));
        settings.set_string('zai-api-key', 'sk-newer');
        assertDeepEqual(runSync(migrateSecrets(settings, store)), ['zai-api-key']);
        assertEqual(store.values.get('zai-api-key'), 'sk-newer');
        assertEqual(settings.get_string('zai-api-key'), '');
        assertDeepEqual(settings.get_strv('keyring-secrets'), ['zai-api-key', 'kimi-api-key']);
    });
});

system.exit(summary());
