import system from 'system';

import {windowRows, windowNotifyRows, windowPeak, windowPlaceholders} from '../../../lib/vendors/window-common.js';
import {Missing, WINDOW_SUFFIXES} from '../../../lib/vendors/placeholder-common.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';

const HOUR = 3_600_000;
const NOW = new Date(1_800_000_000_000);
const IN_1H = new Date(NOW.getTime() + HOUR);
const theme = {green: 'g', yellow: 'y', orange: 'o', red: 'r', dim: 'd', fg: 'f'};
const up = s => s.toUpperCase();

const WINDOWS = [
    {key: 'session', icon: 'i-s', label: _ => _('Session'), shared: 'session', fallbackMs: 5 * HOUR},
    {key: 'weekly', icon: 'i-w', label: _ => _('Weekly'), shared: 'weekly', fallbackMs: 168 * HOUR},
    {key: 'extraPool', name: 'extra', notifyKey: 'extra-pool', icon: 'i-x', label: _ => _('Extra')},
];
const win = (utilizationPct, resetsAt = IN_1H, windowMs = 5 * HOUR) => ({utilizationPct, resetsAt, windowMs});

describe('windowRows', () => {
    it('one row per window present, in table order, labels translated', () => {
        const rows = windowRows(WINDOWS, {session: win(40), weekly: null, extraPool: win(7, null, null)}, {now: NOW, theme, _: up});
        assertDeepEqual(rows.map(r => [r.kind, r.icon, r.title, r.pct]), [['window', 'i-s', 'SESSION', 40], ['window', 'i-x', 'EXTRA', 7]]);
    });
    it('no window is no row', () => assertEqual(windowRows(WINDOWS, {}, {now: NOW, theme, _: s => s}).length, 0));
});

describe('windowNotifyRows', () => {
    const snap = {session: win(90), weekly: win(10, null), extraPool: win(5, IN_1H, null)};

    it('a row per window present; windowMs only when known', () => {
        assertDeepEqual(windowNotifyRows(WINDOWS, snap, {_: up}), [
            {key: 'session', label: 'SESSION', percent: 90, resetsAt: IN_1H, windowMs: 5 * HOUR},
            {key: 'weekly', label: 'WEEKLY', percent: 10, resetsAt: null, windowMs: 5 * HOUR},
            {key: 'extra-pool', label: 'EXTRA', percent: 5, resetsAt: IN_1H},
        ]);
    });
    it('needsReset drops the windows without one', () =>
        assertEqual(windowNotifyRows(WINDOWS, snap, {_: up}, {needsReset: true}).map(r => r.key).join(','), 'session,extra-pool'));
});

describe('windowPeak', () => {
    it('the highest window, one that resets on a tie', () => {
        assertDeepEqual(windowPeak(WINDOWS, {session: win(30, null), weekly: win(80)}), {percent: 80, resetsAt: IN_1H});
        assertDeepEqual(windowPeak(WINDOWS, {session: win(50), weekly: win(50, null)}), {percent: 50, resetsAt: IN_1H});
    });
    it('a zero window keeps its reset unless skipZero', () => {
        assertDeepEqual(windowPeak(WINDOWS, {weekly: win(0)}), {percent: 0, resetsAt: IN_1H});
        assertDeepEqual(windowPeak(WINDOWS, {weekly: win(0)}, {skipZero: true}), {percent: 0, resetsAt: null});
    });
    it('no window, no percentage', () => assertDeepEqual(windowPeak(WINDOWS, {}), {percent: null, resetsAt: null}));
});

describe('windowPlaceholders', () => {
    const fill = (snapshot, opts) => {
        const m = new Map();
        windowPlaceholders(m, WINDOWS, snapshot, {now: NOW}, {prefix: 'zz', missing: Missing.BLANK, ...opts});
        return m;
    };

    it('names each window by its placeholder name, and the shared keys without the indicator', () => {
        const m = fill({session: win(40), weekly: win(5), extraPool: win(9)});
        assertEqual(m.get('zz_session_pct'), '40');
        assertEqual(m.get('zz_extra_pct'), '9');
        assertEqual(m.has('zz_session_pace_indicator'), true);
        assertEqual(m.get('session_pct'), '40');
        assertEqual(m.get('weekly_pct'), '5');
        assertEqual(m.has('session_pace_indicator'), false);
        assertEqual(m.has('extra_pct'), false);
    });
    it('the missing rule must be named', () => {
        let threw = false;
        try {
            // Every window present: still checked, so a test catches it.
            windowPlaceholders(new Map(), WINDOWS, {session: win(1), weekly: win(1), extraPool: win(1)}, {now: NOW}, {prefix: 'zz'});
        } catch (e) {
            threw = e instanceof TypeError;
        }
        assertEqual(threw, true);
    });
    it("missing: 'blank' renders empty strings", () => {
        const m = fill({});
        assertEqual(m.get('zz_session_pct'), '');
        assertEqual(m.get('session_pct'), '');
        assertEqual(m.get('session_reset'), '');
    });
    it("missing: 'zero' renders 0% against the fallback length", () => {
        const m = fill({}, {missing: Missing.ZERO});
        assertEqual(m.get('zz_weekly_pct'), '0');
        assertEqual(m.get('weekly_pct'), '0');
        assertEqual(m.get('weekly_elapsed'), fill({weekly: win(0, null, 168 * HOUR)}).get('weekly_elapsed'));
    });
    it('sharedMissing differs from the vendor keys', () => {
        const m = fill({}, {sharedMissing: Missing.ZERO});
        assertEqual(m.get('zz_session_pct'), '');
        assertEqual(m.get('session_pct'), '0');
    });
    it('sharedSuffixes can carry the pace indicator', () =>
        assertEqual(fill({session: win(40)}, {sharedSuffixes: WINDOW_SUFFIXES}).has('session_pace_indicator'), true));
    it('suffixes narrows the vendor keys', () => {
        const m = fill({session: win(40)}, {suffixes: ['pct', 'reset']});
        assertEqual(m.has('zz_session_pct'), true);
        assertEqual(m.has('zz_session_elapsed'), false);
        assertEqual(m.has('session_elapsed'), true);
    });
    it('a window names its own suffixes, whatever the call asks', () => {
        const windows = [WINDOWS[0], {...WINDOWS[2], suffixes: ['pct', 'reset']}];
        const m = new Map();
        windowPlaceholders(m, windows, {session: win(40), extraPool: win(9)}, {now: NOW}, {prefix: 'zz', missing: Missing.BLANK});
        assertEqual(m.has('zz_session_pace'), true);
        assertEqual(m.get('zz_extra_pct'), '9');
        assertEqual(m.has('zz_extra_pace'), false);
        assertEqual(m.has('zz_extra_elapsed'), false);
    });
    it('a window without its own length takes the fallback', () => {
        const own = fill({session: win(40, IN_1H, 5 * HOUR)});
        assertEqual(fill({session: {utilizationPct: 40, resetsAt: IN_1H}}).get('session_elapsed'), own.get('session_elapsed'));
    });
});

system.exit(summary());
