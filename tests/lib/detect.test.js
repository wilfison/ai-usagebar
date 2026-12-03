import system from 'system';

import {plan, candidates, detect, hasLocalCredentials, DETECTABLE} from '../../lib/detect.js';
import {VENDOR_IDS} from '../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

const keyed = (over = {}) => ({enabled: false, apiKeyEnv: null, apiKey: null, ...over});
function config(vendors = {}) {
    const v = {anthropic: {enabled: false}, openai: {enabled: false}, custom: keyed({apiKey: 'x'})};
    for (const id of VENDOR_IDS)
        v[id] ??= keyed();
    return {vendors: {...v, ...vendors}};
}

describe('plan (port of upstream detect.rs)', () => {
    it('enables only unknown vendors that are off and present', () => {
        const p = plan({known: ['kimi'], enabled: ['anthropic'], present: ['anthropic', 'kimi', 'deepseek']});
        assertDeepEqual(p.enable, ['deepseek']);
    });
    it('a known vendor turned off stays off', () => {
        assertDeepEqual(plan({known: ['deepseek'], enabled: [], present: ['deepseek']}).enable, []);
    });
    it('an enabled vendor only becomes known', () => {
        const p = plan({known: [], enabled: ['zai'], present: ['zai']});
        assertDeepEqual(p.enable, []);
        assertEqual(p.known.includes('zai'), true);
    });
    it('enables in canonical order', () => {
        assertDeepEqual(plan({known: [], enabled: [], present: ['mistral', 'deepseek', 'zai']}).enable, ['zai', 'deepseek', 'mistral']);
    });
    it('known is the union in canonical order without duplicates', () => {
        const p = plan({known: ['mistral', 'kimi', 'kimi'], enabled: [], present: []});
        assertDeepEqual(p.known, DETECTABLE);
        assertEqual(new Set(p.known).size, p.known.length);
    });
    it('a vendor without a credential is known and gets no second chance', () => {
        const first = plan({known: [], enabled: [], present: []});
        assertEqual(first.known.includes('moonshot'), true);
        assertDeepEqual(plan({known: first.known, enabled: [], present: ['moonshot']}).enable, []);
    });
    it('the custom provider is never enabled nor marked known', () => {
        const p = plan({known: [], enabled: [], present: ['custom']});
        assertEqual(p.enable.includes('custom'), false);
        assertEqual(p.known.includes('custom'), false);
    });
    it('candidates skip known and enabled vendors', () => {
        assertEqual(candidates({known: ['zai'], enabled: ['kimi']}).some(id => id === 'zai' || id === 'kimi'), false);
    });
});

describe('hasLocalCredentials', () => {
    const env = {DEEPSEEK_API_KEY: 'sk', EMPTY: '  '};
    const getenv = k => env[k] ?? null;
    it('a non-empty env var or inline key counts', () => {
        assertEqual(hasLocalCredentials('deepseek', config({deepseek: keyed({apiKeyEnv: 'DEEPSEEK_API_KEY'})}), getenv), true);
        assertEqual(hasLocalCredentials('kimi', config({kimi: keyed({apiKeyEnv: 'EMPTY'})}), getenv), false);
        assertEqual(hasLocalCredentials('mistral', config({mistral: keyed({apiKey: 'k'})}), getenv), true);
        assertEqual(hasLocalCredentials('zai', config(), getenv), false);
    });
    it('a getenv that throws counts as absent', () => {
        assertEqual(hasLocalCredentials('deepseek', config({deepseek: keyed({apiKeyEnv: 'X'})}), () => {
            throw new Error('boom');
        }), false);
    });
});

describe('detect', () => {
    it('enables the off vendors with a key, never Anthropic, OpenAI or custom', () => {
        const cfg = config({deepseek: keyed({apiKey: 'k'}), zai: keyed({enabled: true, apiKey: 'z'})});
        const p = detect({known: [], config: cfg, getenv: () => null});
        assertDeepEqual(p.enable, ['deepseek']);
        for (const id of ['anthropic', 'openai', 'custom'])
            assertEqual(DETECTABLE.includes(id), false, id);
    });
});

system.exit(summary());
