import system from 'system';

import {ContextStore} from '../../lib/context-store.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {runSync} from '../_harness.js';

const CONFIG = {context: {enabled: true, projectsPath: '/p', modelWindows: {}, windowTokens: null}};
const OK = {ok: true};
const claude = {id: 'anthropic', contextSessions: true, activityDir: () => '/s'};

// A store whose scans answer what the test queued, the option switched by `state.on`.
function setup({scans = [], activity = []} = {}) {
    const state = {on: true, changed: [], dirs: [], roots: []};
    const store = new ContextStore({
        scanSessions: ({root}) => {
            state.roots.push(root);
            return (scans.shift() ?? (() => Promise.resolve({sessions: []})))();
        },
        scanActivity: ({dir}) => {
            state.dirs.push(dir);
            return activity.shift() ?? Promise.resolve({working: 0, waiting: 0});
        },
        signal: null,
        isCancelled: e => e === 'cancelled',
        isOn: () => state.on,
        onChange: id => state.changed.push(id),
    });
    return {store, state};
}

describe('ContextStore.update', () => {
    it('reads what each capability asks for', () => {
        const {store, state} = setup();
        runSync(store.update(claude, OK, CONFIG));
        runSync(store.update({id: 'openai', contextSessions: false, activityDir: () => null}, OK, CONFIG));
        assertDeepEqual(state.roots, ['/p']);
        assertDeepEqual(state.dirs, ['/s']);
        assertDeepEqual(store.sessions('anthropic'), {sessions: []});
        assertEqual(store.sessions('openai'), null);
    });

    it('a failed result or the option off forgets the vendor, reading nothing', () => {
        for (const [res, config] of [[{ok: false}, CONFIG], [OK, {context: {enabled: false}}]]) {
            const {store, state} = setup();
            runSync(store.update(claude, OK, CONFIG));
            runSync(store.update(claude, res, config));
            assertEqual(store.sessions('anthropic'), null);
            assertEqual(store.activity('anthropic'), null);
            assertEqual(state.roots.length, 1);
        }
    });

    it('a failed scan keeps the last reading and never rejects', () => {
        const {store} = setup({scans: [() => Promise.resolve({sessions: [1]}), () => Promise.reject('cancelled')]});
        runSync(store.update(claude, OK, CONFIG));
        runSync(store.update(claude, OK, CONFIG));
        assertDeepEqual(store.sessions('anthropic'), {sessions: [1]});
    });

    it('a scan landing after the option went off leaves nothing', () => {
        let land;
        const {store, state} = setup({scans: [() => new Promise(r => (land = r))]});
        const pending = store.update(claude, OK, CONFIG);
        runSync(Promise.resolve().then(() => {}));
        assertEqual(state.roots.length, 1, 'the scan is in flight');
        state.on = false;
        land({sessions: [1]});
        runSync(pending);
        state.on = true;
        assertEqual(store.sessions('anthropic'), null);
    });
});

describe('ContextStore.rescanActivity', () => {
    it('tells only of a count that moved', () => {
        const busy = {working: 1, waiting: 0};
        const {store, state} = setup({activity: [Promise.resolve({working: 0, waiting: 0}), Promise.resolve(busy), Promise.resolve({...busy})]});
        for (let i = 0; i < 3; i++)
            runSync(store.rescanActivity([claude], CONFIG));
        assertDeepEqual(state.changed, ['anthropic']);
        assertDeepEqual(store.activity('anthropic'), busy);
    });

    it('asking again while one runs joins it', () => {
        const {store, state} = setup();
        runSync(Promise.all([store.rescanActivity([claude], CONFIG), store.rescanActivity([claude], CONFIG)]));
        assertEqual(state.dirs.length, 1);
    });

    it('a read that started first and lands last does not replace the newer one', () => {
        let older, newer;
        const {store} = setup({activity: [new Promise(r => (older = r)), new Promise(r => (newer = r))]});
        // A refresh and the popup reading at once.
        const first = store.update({...claude, contextSessions: false}, OK, CONFIG);
        const second = store.rescanActivity([claude], CONFIG);
        newer({working: 0, waiting: 1});
        older({working: 1, waiting: 0});
        runSync(Promise.all([first, second]));
        assertDeepEqual(store.activity('anthropic'), {working: 0, waiting: 1});
    });

    it('a read in flight when the store is cleared brings nothing back', () => {
        let land;
        const {store} = setup({activity: [new Promise(r => (land = r))]});
        const pending = store.rescanActivity([claude], CONFIG);
        store.clear();
        land({working: 1, waiting: 0});
        runSync(pending);
        assertEqual(store.activity('anthropic'), null);
    });
});

system.exit(summary());
