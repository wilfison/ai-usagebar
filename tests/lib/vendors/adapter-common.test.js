import system from 'system';

import {vendorAdapter, guardedFetch, apiKeyFetch, displayResult} from '../../../lib/vendors/adapter-common.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {runSync} from '../../_harness.js';

const parser = {
    ICON: 'i',
    VENDOR_SHORT: 'abc',
    placeholders: () => new Map(),
    notifyRows: () => [],
    resetCredits: () => [],
    fakeSnapshot: () => ({fake: true}),
    peakUsage: () => ({percent: 0, resetsAt: null}),
};
const severity = () => 'low';
const buildSection = () => ({rows: []});

function recorder() {
    const calls = [];
    const fn = deps => {
        calls.push(deps);
        return Promise.resolve({ok: true, deps});
    };
    fn.calls = calls;
    return fn;
}

const CTX = {cache: 'C', http: 'H', signal: 'S', now: 'N'};

describe('vendorAdapter', () => {
    it('wires the parser, section and fetch into the adapter contract', () => {
        const fetch = () => null;
        const a = vendorAdapter({id: 'zz', parser, buildSection, fetchSnapshot: fetch});
        assertDeepEqual(Object.keys(a).sort(), [
            'activityDir', 'buildSection', 'contextSessions', 'display', 'errorPlan', 'errorText', 'fakeSnapshot', 'fetchSnapshot', 'icon',
            'id', 'notifyRows', 'peakUsage', 'placeholders', 'resetCredits', 'severity', 'shortCode', 'statusPage',
        ]);
        assertEqual(a.id, 'zz');
        assertEqual(a.icon, 'i');
        assertEqual(a.shortCode(), 'abc');
        assertEqual(a.fetchSnapshot, fetch);
        assertEqual(a.fakeSnapshot, parser.fakeSnapshot);
    });
    it('puts the icon and short code in the placeholders, unless the parser names its own', () => {
        const labelsOf = own => Object.fromEntries(vendorAdapter({
            id: 'zz', parser: {...parser, placeholders: () => new Map(own)}, buildSection, fetchSnapshot: () => null,
        }).placeholders({}));
        assertDeepEqual(labelsOf([['plan', 'P']]), {icon: 'i', vendor_short: 'abc', plan: 'P'});
        assertEqual(labelsOf([['vendor_short', 'own']]).vendor_short, 'own');
    });
    it('fills the render context of the parser and section calls', () => {
        const seen = [];
        const spy = name => (...args) => {
            seen.push([name, args.at(-1)]);
            return name === 'placeholders' ? new Map() : [];
        };
        const a = vendorAdapter({id: 'zz', parser: {...parser, placeholders: spy('placeholders'), notifyRows: spy('notifyRows')},
            buildSection: spy('buildSection'), fetchSnapshot: () => null});
        const now = new Date(0);
        a.placeholders({}, {now});
        a.notifyRows({});
        a.buildSection({}, {}, {theme: 'T'});
        assertEqual(seen[0][1].now, now);
        assertEqual(seen[1][1]._('x'), 'x');
        assertEqual(seen[2][1].theme, 'T');
        assertEqual(seen[2][1].ngettext('a', 'b', 2), 'b');
    });
    it('leaves fakeSnapshot out when the parser has none', () => {
        const {fakeSnapshot: _f, ...plain} = parser;
        const a = vendorAdapter({id: 'zz', parser: plain, buildSection, fetchSnapshot: () => null});
        assertEqual('fakeSnapshot' in a, false);
    });
    it('declares no optional capability by default', () => {
        const a = vendorAdapter({id: 'zz', parser, buildSection, fetchSnapshot: () => null});
        assertEqual(a.statusPage, null);
        assertEqual(a.contextSessions, false);
        assertEqual(a.activityDir({}), null);
        assertEqual(a.errorPlan({ok: false, kind: 'error', plan: 'Max'}), undefined);
        assertEqual(a.errorText({ok: false, kind: 'error', code: 'mine', message: 'm'}), 'm');
        // A code with no text and no message still says what failed.
        assertEqual(a.errorText({ok: false, kind: 'error', code: 'mine', status: 402}), 'HTTP 402');
        assertEqual(a.errorText({ok: false, kind: 'error', code: 'mine'}), 'mine');
    });
    it('words its own error codes, in the error and in the section context', () => {
        const errorTexts = {mine: (e, _) => `${_('own')} ${e.status}`};
        let ctx = null;
        const a = vendorAdapter({id: 'zz', parser, fetchSnapshot: () => null, errorTexts,
            buildSection: (_s, _m, c) => {
                ctx = c;
                return {rows: []};
            }});
        assertEqual(a.errorText({ok: false, kind: 'error', code: 'mine', status: 403}, s => `[${s}]`), '[own] 403');
        assertEqual(a.errorText({ok: false, kind: 'error', code: 'rate-limited', retryInMs: 1000}).startsWith('rate limited'), true);
        a.buildSection({}, {});
        assertEqual(ctx.errorTexts, errorTexts);
    });
    it('passes extra fields through', () => {
        const a = vendorAdapter({id: 'zz', parser, buildSection, fetchSnapshot: () => null, extra: {shortCode: () => 'X'}});
        assertEqual(a.shortCode(), 'X');
    });
});

describe('guardedFetch', () => {
    it('merges the prepared deps over cache, http, signal and now', () => {
        const fetch = recorder();
        runSync(guardedFetch(() => ({credsPath: '/p'}), fetch)(CTX));
        assertDeepEqual(fetch.calls[0], {cache: 'C', http: 'H', signal: 'S', now: 'N', credsPath: '/p'});
    });
    it('a throwing prepare is an error result, with no fetch', () => {
        const fetch = recorder();
        const r = runSync(guardedFetch(() => {
            throw new Error('no path');
        }, fetch)(CTX));
        assertDeepEqual(r, {ok: false, kind: 'error', code: 'failed', message: 'no path'});
        assertEqual(fetch.calls.length, 0);
    });
});

describe('apiKeyFetch', () => {
    const config = (cfg, getenv) => ({...CTX, getenv, config: {vendors: {zz: cfg}}});

    it('the env var wins over the inline key', () => {
        const fetch = recorder();
        const getenv = name => (name === 'ZZ_KEY' ? 'from-env' : null);
        runSync(apiKeyFetch({label: 'ZZ', vendor: 'zz', fetchSnapshot: fetch})(config({apiKeyEnv: 'ZZ_KEY', apiKey: 'inline'}, getenv)));
        assertEqual(fetch.calls[0].apiKey, 'from-env');
    });
    it('falls back to the inline key', () => {
        const fetch = recorder();
        runSync(apiKeyFetch({label: 'ZZ', vendor: 'zz', fetchSnapshot: fetch})(config({apiKeyEnv: 'ZZ_KEY', apiKey: 'inline'}, () => null)));
        assertEqual(fetch.calls[0].apiKey, 'inline');
    });
    it('no key at all is an error naming the vendor', () => {
        const r = runSync(apiKeyFetch({label: 'ZZ', vendor: 'zz', fetchSnapshot: recorder()})(config({apiKeyEnv: 'ZZ_KEY', apiKey: null}, () => null)));
        assertEqual(r.ok, false);
        assertEqual(r.message.startsWith('ZZ: no API key; export ZZ_KEY'), true, r.message);
    });
    it('without a label the error names the vendor by its display label', () => {
        const ctx = {...CTX, config: {vendors: {zai: {apiKeyEnv: null, apiKey: null}}}};
        const r = runSync(apiKeyFetch({vendor: 'zai', fetchSnapshot: recorder()})(ctx));
        assertEqual(r.message.startsWith('Z.AI: no API key'), true, r.message);
    });
    it('a ctx without getenv reads no variable', () => {
        const fetch = recorder();
        runSync(apiKeyFetch({label: 'ZZ', vendor: 'zz', fetchSnapshot: fetch})(config({apiKeyEnv: 'ZZ_KEY', apiKey: 'inline'})));
        assertEqual(fetch.calls[0].apiKey, 'inline');
    });
    it('adds what extra derives from the vendor config', () => {
        const fetch = recorder();
        const getenv = () => 'k';
        runSync(apiKeyFetch({
            label: 'ZZ', vendor: 'zz', fetchSnapshot: fetch,
            extra: (cfg, env) => ({plan: cfg.plan, sawGetenv: env === getenv}),
        })(config({apiKeyEnv: 'E', apiKey: null, plan: 'Pro'}, getenv)));
        assertEqual(fetch.calls[0].plan, 'Pro');
        assertEqual(fetch.calls[0].sawGetenv, true);
        assertEqual(fetch.calls[0].cache, 'C');
    });
});

describe('vendorAdapter: default severity', () => {
    const make = (peak, more = {}) => vendorAdapter({id: 'zz', parser: {...parser, peakUsage: () => peak, ...more}, buildSection, fetchSnapshot: () => null});

    it('derives the severity from the peak usage', () => {
        assertEqual(make({percent: 95, resetsAt: null}).severity({}), 'critical');
        assertEqual(make({percent: 10, resetsAt: null}).severity({}), 'low');
    });
    it('no peak reads as low', () => assertEqual(make({percent: null, resetsAt: null}).severity({}), 'low'));
    it("the parser's own severity wins", () => assertEqual(make({percent: 99}, {severity}).severity({}), 'low'));
    it('no resetCredits in the parser means none', () => {
        const {resetCredits: _dropped, ...bare} = parser;
        assertDeepEqual(vendorAdapter({id: 'zz', parser: bare, buildSection, fetchSnapshot: () => null}).resetCredits({}), []);
    });
});

describe('displayResult', () => {
    const adapter = {display: (snap, config) => ({...snap, tank: config.tank})};
    it('applies the display settings to a successful result', () => {
        const r = displayResult(adapter, {ok: true, stale: false, snapshot: {balance: 1}}, {tank: 9});
        assertEqual(r.snapshot.tank, 9);
        assertEqual(r.snapshot.balance, 1);
    });
    it('passes errors and loading through', () => {
        const err = {ok: false, kind: 'error'};
        assertEqual(displayResult(adapter, err, {}), err);
    });
    it('the default display is the identity', () => {
        const a = vendorAdapter({id: 'x', parser: {peakUsage: () => ({percent: 0})}, buildSection: () => null, fetchSnapshot: () => null});
        const snap = {a: 1};
        assertEqual(a.display(snap, {}), snap);
    });
});

system.exit(summary());
