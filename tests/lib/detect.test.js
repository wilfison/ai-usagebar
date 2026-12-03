import system from 'system';

import {plan, candidates, detect, hasLocalCredentials, DETECTABLE} from '../../lib/detect.js';
import {VENDOR_IDS} from '../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {runSync} from '../_harness.js';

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
        assertDeepEqual(plan({known: [], enabled: [], present: ['mistral', 'deepseek', 'openai']}).enable, ['openai', 'deepseek', 'mistral']);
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
    const deps = {getenv: k => env[k] ?? null, readable: async p => p === '/ok', files: {anthropic: '/ok', openai: '/missing'}};
    const has = (id, cfg) => runSync(hasLocalCredentials(id, cfg, deps));
    it('a readable credentials file counts', () => {
        assertEqual(has('anthropic', config()), true);
        assertEqual(has('openai', config()), false);
    });
    it('a non-empty env var or inline key counts', () => {
        assertEqual(has('deepseek', config({deepseek: keyed({apiKeyEnv: 'DEEPSEEK_API_KEY'})})), true);
        assertEqual(has('kimi', config({kimi: keyed({apiKeyEnv: 'EMPTY'})})), false);
        assertEqual(has('mistral', config({mistral: keyed({apiKey: 'k'})})), true);
        assertEqual(has('zai', config()), false);
    });
    it('a probe that throws counts as absent', () => {
        assertEqual(runSync(hasLocalCredentials('anthropic', config(), {...deps, readable: () => {
            throw new Error('boom');
        }})), false);
    });
});

describe('detect', () => {
    it('probes only candidates and plans', () => {
        const probed = [];
        const readable = async p => {
            probed.push(p);
            return true;
        };
        const cfg = config({openai: {enabled: true}, deepseek: keyed({apiKey: 'k'})});
        const p = runSync(detect({known: [], config: cfg, getenv: () => null, readable, files: {anthropic: '/a', openai: '/o'}}));
        assertDeepEqual(p.enable, ['anthropic', 'deepseek']);
        assertDeepEqual(probed, ['/a']);
    });
});

system.exit(summary());
