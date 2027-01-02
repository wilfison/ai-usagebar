import system from 'system';

import {VendorPoller, RETRY_GAP_MS} from '../../lib/vendor-poller.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {runSync} from '../_harness.js';

const NOW = 1_800_000_000_000;

// A run whose fetches settle when the test says so.
function deferredRun() {
    const pending = [];
    const run = id => new Promise(resolve => pending.push({id, resolve}));
    return {run, pending, settle: (res, i = 0) => pending.splice(i, 1)[0].resolve({res})};
}

function poller({run, polled = ['a'], isEnabled} = {}) {
    const events = [];
    const p = new VendorPoller({
        run,
        isPolled: id => polled.includes(id),
        isEnabled,
        onStart: id => events.push(['start', id]),
        onResult: (id, out, {all}) => events.push(['result', id, out.res.kind ?? 'ok', all]),
        now: () => NOW,
    });
    return {p, events};
}

const ok = (cacheAgeMs = 0) => ({ok: true, snapshot: {}, stale: false, cacheAgeMs});

describe('VendorPoller', () => {
    it('stores the result and the instant it was fetched', () => {
        const {p, events} = poller({run: () => Promise.resolve({res: ok(5000)})});
        runSync(p.refresh('a'));
        assertEqual(p.result('a').ok, true);
        assertEqual(p.fetchedAt('a').getTime(), NOW - 5000);
        assertDeepEqual(events, [['start', 'a'], ['result', 'a', 'ok', false]]);
    });

    it('a failed fetch keeps the last fetch instant', () => {
        let res = ok();
        const {p} = poller({run: () => Promise.resolve({res})});
        runSync(p.refresh('a'));
        res = {ok: false, kind: 'error', message: 'x'};
        runSync(p.refresh('a'));
        assertEqual(p.result('a').kind, 'error');
        assertEqual(p.fetchedAt('a').getTime(), NOW);
    });

    it('a throwing run becomes an error result', () => {
        const {p} = poller({run: () => Promise.reject(new Error('boom'))});
        runSync(p.refresh('a'));
        assertDeepEqual(p.result('a'), {ok: false, kind: 'error', code: 'failed', message: 'boom'});
    });

    it('requests during a fetch coalesce into one rerun for a polled vendor', () => {
        const d = deferredRun();
        const {p, events} = poller({run: d.run});
        const first = p.refresh('a');
        p.refresh('a');
        p.refresh('a');
        d.settle(ok());
        runSync(Promise.resolve());
        assertEqual(d.pending.length, 1, 'one rerun');
        d.settle(ok());
        runSync(first);
        assertEqual(events.filter(e => e[0] === 'start').length, 2);
    });

    it('a coalesced rerun for a vendor no longer polled is dropped', () => {
        const d = deferredRun();
        const {p} = poller({run: d.run, polled: []});
        const first = p.refresh('b');
        p.refresh('b');
        d.settle(ok());
        runSync(first);
        assertEqual(d.pending.length, 0);
    });

    it('a coalesced "refresh all" reruns even when not polled, and says so', () => {
        const d = deferredRun();
        const {p, events} = poller({run: d.run, polled: []});
        const first = p.refresh('b');
        p.refresh('b', {all: true});
        d.settle(ok());
        runSync(Promise.resolve());
        d.settle(ok());
        runSync(first);
        assertDeepEqual(events.filter(e => e[0] === 'result'), [['result', 'b', 'ok', false], ['result', 'b', 'ok', true]]);
    });

    it('a rerun for changed settings runs even when not polled, without "refresh all"', () => {
        const d = deferredRun();
        const {p, events} = poller({run: d.run, polled: []});
        const first = p.refresh('b');
        p.refresh('b', {outdated: true});
        d.settle(ok());
        runSync(Promise.resolve());
        d.settle(ok());
        runSync(first);
        assertDeepEqual(events.filter(e => e[0] === 'result'), [['result', 'b', 'ok', false], ['result', 'b', 'ok', false]]);
    });

    it('a rerun for changed settings is dropped once its vendor is off', () => {
        const d = deferredRun();
        const {p} = poller({run: d.run, polled: [], isEnabled: () => false});
        const first = p.refresh('b');
        p.refresh('b', {outdated: true});
        d.settle(ok());
        runSync(first);
        assertEqual(d.pending.length, 0);
    });

    it('after destroy a late result is dropped', () => {
        const d = deferredRun();
        const {p, events} = poller({run: d.run});
        const first = p.refresh('a');
        p.destroy();
        d.settle(ok());
        runSync(first);
        assertEqual(p.result('a'), undefined);
        assertDeepEqual(events, [['start', 'a']]);
    });

    it('a refresh after destroy starts nothing', () => {
        let runs = 0;
        const {p, events} = poller({run: () => {
            runs++;
            return Promise.resolve({res: ok()});
        }});
        p.destroy();
        runSync(p.refresh('a'));
        assertEqual(runs, 0);
        assertDeepEqual(events, []);
    });

    it('seed marks a vendor loading only when it has nothing yet', () => {
        const {p} = poller({run: () => Promise.resolve({res: ok()})});
        p.seed('a');
        assertEqual(p.result('a').kind, 'loading');
        runSync(p.refresh('a'));
        p.seed('a');
        assertEqual(p.result('a').ok, true);
        assertDeepEqual(p.entries().map(([id]) => id), ['a']);
    });
});

describe('VendorPoller: late', () => {
    const MAX_AGE = 300_000;
    // A poller whose clock and next result the test moves.
    function clocked() {
        const state = {now: NOW, res: ok()};
        const p = new VendorPoller({run: () => Promise.resolve({res: state.res}), isPolled: () => true, now: () => state.now});
        const fetchAs = res => {
            state.res = res;
            runSync(p.refresh('a'));
        };
        return {p, state, fetchAs};
    }
    const stale = {ok: true, snapshot: {}, stale: true, cacheAgeMs: 900_000};

    it('a vendor with no result, or only its loading seed, is late', () => {
        const {p} = clocked();
        assertDeepEqual(p.late(['a'], MAX_AGE), ['a']);
        p.seed('a');
        assertDeepEqual(p.late(['a'], MAX_AGE), ['a']);
    });

    it('a fetch that failed offline with no cache is late at once', () => {
        const {p, fetchAs} = clocked();
        fetchAs({ok: false, kind: 'error', code: 'network', message: 'x'});
        assertDeepEqual(p.late(['a'], MAX_AGE), ['a']);
    });

    it('a fresh reading is late only once the interval has passed', () => {
        const {p, state, fetchAs} = clocked();
        fetchAs(ok());
        state.now = NOW + MAX_AGE - 1;
        assertDeepEqual(p.late(['a'], MAX_AGE), []);
        state.now = NOW + MAX_AGE;
        assertDeepEqual(p.late(['a'], MAX_AGE), ['a']);
    });

    it('the interval counts from the last try, not from the age of a cached reading', () => {
        const {p, state, fetchAs} = clocked();
        fetchAs(ok(MAX_AGE));
        state.now = NOW + 1000;
        assertDeepEqual(p.late(['a'], MAX_AGE), []);
    });

    it('a stale reading is asked again after the retry gap, not before', () => {
        const {p, state, fetchAs} = clocked();
        fetchAs(stale);
        state.now = NOW + RETRY_GAP_MS - 1;
        assertDeepEqual(p.late(['a'], MAX_AGE), []);
        state.now = NOW + RETRY_GAP_MS;
        assertDeepEqual(p.late(['a'], MAX_AGE), ['a']);
    });

    it('a plain error waits for the interval', () => {
        const {p, state, fetchAs} = clocked();
        fetchAs({ok: false, kind: 'error', code: 'auth-rejected', status: 401});
        state.now = NOW + RETRY_GAP_MS;
        assertDeepEqual(p.late(['a'], MAX_AGE), []);
        state.now = NOW + MAX_AGE;
        assertDeepEqual(p.late(['a'], MAX_AGE), ['a']);
    });

    it('answers only for the ids asked, in their order', () => {
        const {p, fetchAs} = clocked();
        fetchAs(ok());
        assertDeepEqual(p.late(['b', 'a', 'c'], MAX_AGE), ['b', 'c']);
    });
});

describe('VendorPoller: latestFetch', () => {
    it('is the newest successful fetch among the ids, or null', () => {
        const ages = {a: 5000, b: 1000};
        const p = new VendorPoller({
            run: id => Promise.resolve({res: id === 'c' ? {ok: false, kind: 'error'} : ok(ages[id])}),
            isPolled: () => true,
            now: () => NOW,
        });
        assertEqual(p.latestFetch(['a', 'b']), null);
        for (const id of ['a', 'b', 'c'])
            runSync(p.refresh(id));
        assertEqual(p.latestFetch(['a', 'b', 'c']).getTime(), NOW - 1000);
        assertEqual(p.latestFetch(['a']).getTime(), NOW - 5000);
        assertEqual(p.latestFetch(['c']), null);
    });
});

system.exit(summary());
