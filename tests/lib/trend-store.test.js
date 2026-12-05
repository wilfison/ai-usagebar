import system from 'system';

import {TrendStore} from '../../lib/trend-store.js';
import {emptyTrend, recordTrend} from '../../lib/trend.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {runSync} from '../_harness.js';

const NOW = new Date('2026-11-25T12:00:00Z');
const RESET = new Date('2026-11-30T12:00:00Z');
const rows = pct => [{key: 'weekly', label: 'Weekly', percent: pct, resetsAt: RESET}];
const points = trend => trend?.series.get('weekly')?.points.map(p => p.pct) ?? [];

// A store over an in-memory disk; `disk` maps an id to its saved trend.
function store({disk = new Map(), on = {value: true}, load} = {}) {
    const events = [];
    const s = new TrendStore({
        load: load ?? (id => {
            events.push(['load', id]);
            return Promise.resolve(disk.get(id) ?? emptyTrend());
        }),
        save: (id, trend) => {
            events.push(['save', id]);
            disk.set(id, trend);
            return Promise.resolve();
        },
        rowsOf: (_id, snapshot) => rows(snapshot.pct),
        isOn: () => on.value,
        onChange: id => events.push(['change', id]),
        now: () => NOW,
    });
    return {s, events, disk, on};
}

describe('TrendStore', () => {
    it('a fresh snapshot loads, records a sample, saves and announces it', () => {
        const {s, events, disk} = store();
        runSync(s.update('a', {pct: 40}));
        assertDeepEqual(points(s.get('a')), [40]);
        assertDeepEqual(points(disk.get('a')), [40]);
        assertDeepEqual(events, [['load', 'a'], ['save', 'a'], ['change', 'a']]);
    });

    it('without a snapshot the history is only loaded, once', () => {
        const disk = new Map([['a', recordTrend(emptyTrend(), rows(10), NOW)]]);
        const {s, events} = store({disk});
        runSync(s.update('a'));
        runSync(s.update('a'));
        assertDeepEqual(points(s.get('a')), [10]);
        assertDeepEqual(events, [['load', 'a'], ['change', 'a']]);
    });

    it('a loaded history is pruned', () => {
        const old = recordTrend(emptyTrend(), rows(10), new Date(NOW.getTime() - 30 * 24 * 3600 * 1000));
        const {s} = store({disk: new Map([['a', old]])});
        runSync(s.update('a'));
        assertDeepEqual(points(s.get('a')), []);
    });

    it('nothing is loaded, saved or kept while the option is off', () => {
        const {s, events} = store({on: {value: false}});
        runSync(s.update('a', {pct: 40}));
        assertEqual(s.get('a'), null);
        assertDeepEqual(events, []);
    });

    it('turning the option off while the disk is busy keeps nothing', () => {
        const on = {value: true};
        const {s, events} = store({on, load: () => {
            on.value = false;
            return Promise.resolve(emptyTrend());
        }});
        runSync(s.update('a', {pct: 40}));
        assertEqual(s.get('a'), null);
        assertDeepEqual(events, []);
    });

    it('two updates of one vendor run one after the other', () => {
        let release;
        const gate = new Promise(resolve => {
            release = resolve;
        });
        let loads = 0;
        const {s, disk} = store({load: () => {
            loads++;
            return gate.then(() => emptyTrend());
        }});
        const first = s.update('a', {pct: 10});
        const second = s.update('a', {pct: 20});
        release();
        runSync(Promise.all([first, second]));
        // The second reads the first's history instead of loading again.
        assertEqual(loads, 1);
        assertDeepEqual(points(disk.get('a')), [20]);
        assertDeepEqual(points(s.get('a')), [20]);
    });

    it('an unreadable file is an empty history', () => {
        const {s} = store({load: () => Promise.reject(new Error('boom'))});
        runSync(s.update('a', {pct: 40}));
        assertDeepEqual(points(s.get('a')), [40]);
    });

    it('a failed save is logged and leaves the chain usable', () => {
        const {s} = store();
        s._save = () => Promise.reject(new Error('disk full'));
        runSync(s.update('a', {pct: 40}));
        assertEqual(s.get('a'), null);
        s._save = () => Promise.resolve();
        runSync(s.update('a', {pct: 50}));
        assertDeepEqual(points(s.get('a')), [50]);
    });

    it('loadAll loads each vendor; clear drops the history held in memory', () => {
        const {s, events} = store();
        runSync(s.loadAll(['a', 'b']));
        assertDeepEqual(events, [['load', 'a'], ['load', 'b'], ['change', 'a'], ['change', 'b']]);
        s.clear();
        assertEqual(s.get('a'), null);
    });

    it('nothing runs after destroy', () => {
        const {s, events} = store();
        s.destroy();
        runSync(s.update('a', {pct: 40}));
        assertEqual(s.get('a'), null);
        assertDeepEqual(events, []);
    });
});

system.exit(summary());
