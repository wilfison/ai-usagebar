import system from 'system';

import {secretKeys, isSecretKey, secretSettings} from '../../lib/secrets.js';
import {readConfig} from '../../lib/config.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {testSettings} from '../_harness.js';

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

system.exit(summary());
