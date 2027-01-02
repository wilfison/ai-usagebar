import system from 'system';

import {VendorStore} from '../../lib/vendor-store.js';
import {readConfig} from '../../lib/config.js';
import {fakeSnapshot} from '../../lib/vendors/anthropic/parser.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {memCache, runSync, testSettings} from '../_harness.js';

const PCTS = Object.freeze({base: 40, elapsed: 0, session: 40, weekly: 40, sonnet: 40, scoped: 40, credits: 40});
const ID = 'anthropic';

// A store of one faked vendor; `state.config` is the live config.
function setup({onChange = () => {}, ...overrides} = {}) {
    const config = extra => readConfig(testSettings({...overrides, ...extra}));
    const state = {config: config(), polled: true, notified: 0, busy: []};
    const store = new VendorStore({
        signal: null,
        devFetch: {
            run: () => Promise.resolve({ok: true, snapshot: fakeSnapshot(PCTS), stale: false, cacheAgeMs: 0, fromNetwork: true}),
            incident: () => Promise.resolve({title: 'down'}),
            fakesUsage: () => true,
            seedsTrend: () => false,
            destroy: () => {},
        },
        makeCache: () => memCache(),
        scanSessions: () => Promise.resolve({sessions: []}),
        scanActivity: () => Promise.resolve({working: 0, waiting: 0}),
        notifier: {maybeNotify: () => Promise.resolve(state.notified++)},
        getConfig: () => state.config,
        isPolled: () => state.polled,
        isLocked: () => false,
        onBusy: (id, busy) => state.busy.push(busy),
        onChange,
    });
    return {store, state, config};
}

describe('VendorStore', () => {
    it('a seeded vendor loads until its first result', () => {
        const {store, state} = setup();
        assertEqual(store.shownResult(ID), undefined);
        store.seed([ID]);
        assertEqual(store.shownResult(ID).kind, 'loading');
        runSync(store.refresh(ID));
        assertEqual(store.shownResult(ID).ok, true);
        assertDeepEqual(state.busy, [true, false]);
        store.destroy();
    });

    it('a vendor no longer polled is stored without a notification', () => {
        const {store, state} = setup();
        state.polled = false;
        runSync(store.refresh(ID));
        assertEqual(store.shownResult(ID).ok, true);
        assertEqual(state.notified, 0);
        runSync(store.refresh(ID, {all: true}));
        assertEqual(state.notified, 1);
        store.destroy();
    });

    it('an option turned off and on again does not show the old incident', () => {
        const {store, state, config} = setup();
        runSync(store.refresh(ID));
        assertEqual(store.cardView(ID, {}).incident.title, 'down');
        state.config = config({'provider-status': false});
        store.applyOptions([ID]);
        state.config = config();
        store.applyOptions([ID]);
        assertEqual(store.cardView(ID, {}).incident, null);
        store.destroy();
    });

    it('status marks turned off mid-fetch keep no incident', () => {
        const {store, state, config} = setup();
        const fetching = store.refresh(ID);
        state.config = config({'provider-status': false});
        store.applyOptions([ID]);
        runSync(fetching);
        state.config = config();
        store.applyOptions([ID]);
        assertEqual(store.cardView(ID, {}).incident, null);
        store.destroy();
    });

    it('a card is drawn without the Claude Code sessions when asked', () => {
        const {store} = setup({'context-enabled': true});
        runSync(store.refresh(ID));
        const labels = opts => store.cardView(ID, {}, opts).model.rows.map(r => r.label ?? r.text);
        const hidden = labels({sessions: false});
        assertEqual(labels().length > hidden.length, true);
        assertEqual(hidden.some(l => /sessions/iu.test(l ?? '')), false);
        store.destroy();
    });

    it('a changed key outdates the vendors it concerns alone', () => {
        const {store, state, config} = setup();
        const ids = ['anthropic', 'deepseek', 'zai'];
        assertDeepEqual(store.outdatedBy(['bar-format'], ids), []);
        assertDeepEqual(store.outdatedBy(['deepseek-currency'], ids), ['deepseek']);
        assertDeepEqual(store.outdatedBy(['deepseek-currency'], ['zai']), []);
        assertDeepEqual(store.outdatedBy([], ids), ['deepseek'], 'left out while off, answered once on again');
        assertDeepEqual(store.outdatedBy([], ids), []);
        assertDeepEqual(store.outdatedBy(['provider-status'], ids), ['anthropic']);
        state.config = config({'provider-status': false});
        assertDeepEqual(store.outdatedBy(['provider-status'], ids), []);
        store.destroy();
    });

    it('a view that throws does not fail the refresh', () => {
        const {store} = setup({onChange: () => {
            throw new Error('render');
        }});
        runSync(store.refresh(ID));
        assertEqual(store.shownResult(ID).ok, true);
        store.destroy();
    });
});

system.exit(summary());
