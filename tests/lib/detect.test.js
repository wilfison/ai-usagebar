import system from 'system';

import {plan, candidates, detect, hasLocalCredentials, DETECTABLE, DETECT_REVISION} from '../../lib/detect.js';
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
        assertDeepEqual(plan({known: [], enabled: [], present: ['mistral', 'deepseek', 'zai']}).enable, ['zai', 'deepseek', 'mistral']);
    });
    it('known is the union in canonical order without duplicates', () => {
        const p = plan({known: ['mistral', 'kimi', 'kimi'], enabled: [], present: []});
        assertDeepEqual(p.known, DETECTABLE.filter(id => id !== 'anthropic' && id !== 'openai'));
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

// A pass over the settings-like `state`, kept between passes as the settings are.
function machine({env = {}, logins = [], vendors = {}, enabled = [], known = [], touched = [], unread = [], revision = DETECT_REVISION} = {}) {
    const state = {known, enabled: new Set(enabled), touched: new Set(touched), logins: new Set(logins), asked: []};
    state.pass = () => {
        const cfg = config(vendors);
        for (const id of VENDOR_IDS)
            cfg.vendors[id] = {...cfg.vendors[id], enabled: state.enabled.has(id)};
        state.asked = [];
        const p = runSync(detect({
            known: state.known, revision, touched: [...state.touched], config: cfg, getenv: k => env[k] ?? null,
            isUnread: key => unread.includes(key),
            hasLogin: async id => {
                state.asked.push(id);
                return state.logins.has(id);
            },
        }));
        state.known = p.known;
        revision = DETECT_REVISION;
        for (const id of p.enable) {
            state.enabled.add(id);
            state.touched.add(id);
        }
        return p.enable;
    };
    state.turnOff = id => {
        state.enabled.delete(id);
        state.touched.add(id);
    };
    return state;
}

describe('detect: a key', () => {
    it('enables the off vendors with a key, never the custom provider', () => {
        const m = machine({enabled: ['zai'], vendors: {deepseek: keyed({apiKey: 'k'}), zai: keyed({apiKey: 'z'})}});
        assertDeepEqual(m.pass(), ['deepseek']);
        assertEqual(DETECTABLE.includes('custom'), false);
    });
    it('one chance: a key set after the first pass turns nothing on', () => {
        const vendors = {};
        const m = machine({vendors});
        assertDeepEqual(m.pass(), []);
        vendors.deepseek = keyed({apiKey: 'k'});
        assertDeepEqual(m.pass(), []);
    });
    it('a switch already used is left alone', () => {
        const m = machine({touched: ['deepseek'], vendors: {deepseek: keyed({apiKey: 'k'})}});
        assertDeepEqual(m.pass(), []);
        assertEqual(m.known.includes('deepseek'), true);
    });
});

describe('detect: a login', () => {
    const ALL = ['anthropic', 'openai', 'kimi'];
    it('found, it turns the vendor on and records it', () => {
        const m = machine({logins: ALL});
        assertDeepEqual(m.pass(), ALL);
        for (const id of ALL)
            assertEqual(m.known.includes(id), true, id);
    });
    it('not found, nothing is recorded and a later pass finds it', () => {
        const m = machine();
        assertDeepEqual(m.pass(), []);
        for (const id of ALL)
            assertEqual(m.known.includes(id), false, id);
        m.logins.add('anthropic');
        assertDeepEqual(m.pass(), ['anthropic']);
    });
    it('turned off by the user, before or after it was found, it never comes back', () => {
        const before = machine({logins: ALL, touched: ALL});
        assertDeepEqual(before.pass(), []);
        assertDeepEqual(before.asked, []);
        const after = machine({logins: ALL});
        after.pass();
        after.turnOff('openai');
        assertDeepEqual(after.pass(), []);
    });
    it('a recorded one is never turned on again, even with its switch reset', () => {
        const m = machine({logins: ALL, known: ALL});
        assertDeepEqual(m.pass(), []);
        assertDeepEqual(m.asked, []);
    });
    it('one that is on is not looked for, nor recorded', () => {
        const m = machine({logins: ALL, enabled: ['anthropic']});
        assertDeepEqual(m.pass(), ['openai', 'kimi']);
        assertEqual(m.known.includes('anthropic'), false);
    });
    it('Kimi takes the file, the key or the variable', () => {
        assertDeepEqual(machine({logins: ['kimi']}).pass(), ['kimi']);
        const key = machine({vendors: {kimi: keyed({apiKey: 'k'})}});
        assertDeepEqual(key.pass(), ['kimi']);
        assertEqual(key.asked.includes('kimi'), false, 'the key is enough');
        assertDeepEqual(machine({env: {K: 'k'}, vendors: {kimi: keyed({apiKeyEnv: 'K'})}}).pass(), ['kimi']);
        const none = machine();
        none.pass();
        assertEqual(none.known.includes('kimi'), false);
    });
    it('only the vendors with a login have their file looked up', () => {
        const m = machine();
        m.pass();
        assertDeepEqual(m.asked, ALL);
    });
});

describe('detect: the first pass of this revision', () => {
    const OLD = ['zai', 'openrouter', 'deepseek', 'kimi', 'mistral'];
    const Z = {zai: keyed({apiKey: 'z'})};

    it('looks again at Z.AI, OpenRouter and Kimi, and at no other recorded one', () => {
        const m = machine({revision: 0, known: OLD, vendors: {...Z, deepseek: keyed({apiKey: 'd'})}, logins: ['kimi']});
        assertDeepEqual(m.pass(), ['zai', 'kimi']);
        assertEqual(m.known.includes('openrouter'), true, 'looked at, without a key');
    });
    it('a Kimi with no login leaves the record, to be looked for later', () => {
        const m = machine({revision: 0, known: OLD});
        m.pass();
        assertEqual(m.known.includes('kimi'), false);
        m.logins.add('kimi');
        assertDeepEqual(m.pass(), ['kimi']);
    });
    it('leaves a switch the user wrote, and its record', () => {
        const m = machine({revision: 0, known: OLD, touched: ['zai', 'kimi'], vendors: Z, logins: ['kimi']});
        assertDeepEqual(m.pass(), []);
        assertEqual(m.known.includes('kimi'), true);
    });
    it('runs once', () => {
        const vendors = {};
        const m = machine({revision: 0, known: OLD, vendors});
        m.pass();
        Object.assign(vendors, Z);
        assertDeepEqual(m.pass(), []);
    });
});

describe('detect: a key the keyring could not hand over', () => {
    it('counts as one, for any vendor with a key', () => {
        assertDeepEqual(machine({unread: ['zai-api-key', 'kimi-api-key', 'grok-api-key']}).pass(), ['zai', 'kimi', 'grok']);
    });
    it('another secret of the vendor does not', () => {
        assertDeepEqual(machine({unread: ['openrouter-management-key']}).pass(), []);
    });
});

system.exit(summary());
