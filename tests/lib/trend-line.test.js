import system from 'system';

import {emptyTrend, recordTrend} from '../../lib/trend.js';
import {ADAPTERS} from '../../lib/vendors/registry.js';
import {defaultTheme} from '../../lib/theme.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {attachTrends, sparkPath} from '../../lib/trend-line.js';

const MIN = 60 * 1000;
const T0 = new Date('2026-11-25T12:00:00Z');
const at = ms => new Date(T0.getTime() + ms);
const RESET = new Date('2026-11-30T12:00:00Z');
const weekly = (percent, resetsAt = RESET) => ({key: 'weekly', label: 'Weekly', percent, resetsAt});

function samples(percents, {row = weekly, step = MIN, start = emptyTrend()} = {}) {
    let trend = start;
    percents.forEach((pct, i) => {
        trend = recordTrend(trend, [row(pct)], at(i * step));
    });
    return trend;
}

describe('attachTrends', () => {
    const trend = samples([10, 20, 30]);

    it('puts the line on the window row titled like the notify row', () => {
        const rows = [{kind: 'window', title: 'Weekly'}, {kind: 'window', title: 'Session'}, {kind: 'footer'}];
        attachTrends(rows, [weekly(30)], trend);
        assertDeepEqual(rows[0].trend, [10, 20, 30]);
        assertEqual('trend' in rows[1], false);
        assertEqual('trend' in rows[2], false);
    });

    it('a repeated label pairs rows in order', () => {
        let trend = emptyTrend();
        const twins = (a, b) => [{key: 'weekly', label: 'Weekly', percent: a, resetsAt: RESET},
            {key: 'scoped:Weekly', label: 'Weekly', percent: b, resetsAt: RESET}];
        for (const [i, [a, b]] of [[1, 50], [2, 60], [3, 70]].entries())
            trend = recordTrend(trend, twins(a, b), at(i * MIN));
        const rows = [{kind: 'window', title: 'Weekly'}, {kind: 'window', title: 'Weekly'}];
        attachTrends(rows, twins(3, 70), trend);
        assertDeepEqual(rows.map(r => r.trend), [[1, 2, 3], [50, 60, 70]]);
    });

    it('two rows with the same key keep their own series', () => {
        const fable = (a, b) => [{key: 'scoped:Fable', label: 'Fable', percent: a, resetsAt: RESET},
            {key: 'scoped:Fable', label: 'Fable', percent: b, resetsAt: RESET}];
        let trend = emptyTrend();
        for (const [i, [a, b]] of [[30, 80], [31, 81], [32, 82]].entries())
            trend = recordTrend(trend, fable(a, b), at(i * MIN));
        const rows = [{kind: 'window', title: 'Fable'}, {kind: 'window', title: 'Fable'}];
        attachTrends(rows, fable(32, 82), trend);
        assertDeepEqual(rows.map(r => r.trend), [[30, 31, 32], [80, 81, 82]]);
    });

    it('no history leaves the rows alone', () => {
        const rows = [{kind: 'window', title: 'Weekly'}];
        attachTrends(rows, [weekly(30)], undefined);
        assertEqual('trend' in rows[0], false);
    });

    // attachTrends matches on wording: every vendor's notify labels must be
    // its window titles, or that window never gets a line.
    it('every vendor titles its window rows like its notify rows', () => {
        const now = new Date();
        const config = {vendors: {custom: {name: 'Custom'}}};
        const ngettext = (one, many, n) => (n === 1 ? one : many);
        for (const [id, adapter] of Object.entries(ADAPTERS)) {
            if (!adapter.fakeSnapshot)
                continue;
            const snap = adapter.fakeSnapshot(40, now, config);
            const model = adapter.buildSection(snap, {stale: false, lastError: null, fetchedAt: now}, {now, theme: defaultTheme(), _: s => s, ngettext});
            const titles = new Set(model.rows.filter(r => r.kind === 'window').map(r => r.title));
            const unmatched = [...titles].filter(t => !adapter.notifyRows(snap, {_: s => s}).some(r => r.label === t));
            assertDeepEqual([id, unmatched], [id, []]);
        }
    });
});

describe('sparkPath', () => {
    it('spans the area inside a 1px inset, the highest value on top', () => {
        assertDeepEqual(sparkPath([0, 50, 100], 12, 12), [[1, 11], [6, 6], [11, 1]]);
    });
    it('scales to the series own range', () => {
        assertDeepEqual(sparkPath([40, 50], 12, 12), [[1, 11], [11, 1]]);
    });
    it('a flat series sits at mid height', () => {
        assertDeepEqual(sparkPath([7, 7, 7], 12, 10), [[1, 5], [6, 5], [11, 5]]);
    });
    it('a single value is one point, not a division by zero', () => {
        assertDeepEqual(sparkPath([7], 12, 10), [[1, 5]]);
    });
});

system.exit(summary());
