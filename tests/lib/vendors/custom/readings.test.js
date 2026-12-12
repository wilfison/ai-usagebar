import system from 'system';

import {parseUsage, codec} from '../../../../lib/vendors/custom/parser.js';
import {customAdapter} from '../../../../lib/vendors/custom/adapter.js';
import {Severity} from '../../../../lib/severity.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';
import {placeholders, peakUsage, shortCode, notifyRows} from '../../../../lib/vendors/custom/readings.js';

const NOW = new Date('2026-06-05T12:00:00Z');

const BODY = JSON.stringify({
    account: {tier: 'Team'},
    usage: {used: 12, limit: 100, pct: '42.6', reset_ms: 1_780_000_000_000, reset_s: '1780000000',
        reset_iso: '2026-06-06T00:00:00Z', left: 3600},
    status: {ok: true, region: 'eu', count: 7, ratio: 0.125},
});

function parse(mapping, body = BODY) {
    return parseUsage(body, mapping, NOW);
}

describe('placeholders / peak / severity', () => {
    const s = parse({planPath: '/account/tier', metrics: [
        {label: 'A', used: '/usage/used', limit: '/usage/limit', resetsAfterSeconds: '/usage/left'},
        {label: 'B', percent: '/usage/pct'},
        {label: 'C', percent: '/status/count'},
    ]});

    it('indexes every metric and aliases the first two', () => {
        const m = placeholders(s, renderCtx({now: NOW}));
        assertEqual(m.get('custom_plan'), 'Team');
        assertEqual(m.get('custom_0_pct'), '12');
        assertEqual(m.get('custom_1_pct'), '43');
        assertEqual(m.get('custom_2_pct'), '7');
        assertEqual(m.get('custom_0_reset'), '1h 00m');
        assertEqual(m.get('session_pct'), '12');
        assertEqual(m.get('weekly_pct'), '43');
    });

    it('session_elapsed/weekly_elapsed: 0 without a window to pace against', () => {
        const m = placeholders(s, renderCtx({now: NOW}));
        assertEqual(m.get('session_elapsed'), '0');
        assertEqual(m.get('weekly_elapsed'), '0');
    });

    it('session_elapsed follows a paced first metric', () => {
        const paced = parse({metrics: [
            {label: 'A', used: '/usage/used', limit: '/usage/limit', resetsAfterSeconds: '/usage/left', windowSecs: 7200},
        ]});
        const m = placeholders(paced, renderCtx({now: NOW}));
        assertEqual(m.get('session_elapsed'), '50');
        assertEqual(m.get('session_pace').length > 0, true);
        // One metric: the weekly alias reads blank, never a literal token.
        for (const suffix of ['pct', 'reset', 'elapsed', 'pace'])
            assertEqual(m.get(`weekly_${suffix}`), '', suffix);
    });

    it('session_pace/weekly_pace are blank without a window to pace against', () => {
        const m = placeholders(s, renderCtx({now: NOW}));
        assertEqual(m.get('session_pace'), '');
        assertEqual(m.get('weekly_pace'), '');
    });

    it('peak and severity follow the highest metric', () => {
        assertEqual(peakUsage(s).percent, 43);
        assertEqual(customAdapter.severity(s), Severity.LOW);
        assertEqual(peakUsage({metrics: []}).percent, null);
    });
});

describe('shortCode', () => {
    it('first three ASCII letters, upper-cased', () => assertEqual(shortCode('My Tool'), 'MYT'));
    it('folds accents and skips punctuation and digits', () => {
        assertEqual(shortCode('Café-Pro'), 'CAF');
        assertEqual(shortCode('9 Ö.k!y'), 'OKY');
    });
    it('keeps what there is when shorter', () => assertEqual(shortCode('AI'), 'AI'));
    it('falls back to CST', () => {
        assertEqual(shortCode('42 !!'), 'CST');
        assertEqual(shortCode(''), 'CST');
        assertEqual(shortCode(undefined), 'CST');
    });
});

describe('notifyRows / cache / vendor_short', () => {
    const s = {...parse({metrics: [{label: 'A', percent: '/usage/pct'}]}), name: 'My Tool'};

    it('one notify row per metric', () => {
        assertDeepEqual(notifyRows(s, renderCtx()), [{key: 'metric:A', label: 'A', percent: 43, resetsAt: null}]);
    });

    it('round-trips through the cache', () => {
        assertDeepEqual(codec.decode(codec.encode(s)), s);
    });

    it('{vendor_short} comes from the name', () => {
        assertEqual(placeholders(s, renderCtx({now: NOW})).get('vendor_short'), 'myt');
        assertEqual(placeholders({...s, name: undefined}, renderCtx({now: NOW})).get('vendor_short'), 'cst');
    });
});

system.exit(summary());
