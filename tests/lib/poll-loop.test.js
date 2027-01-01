import system from 'system';

import {MIN_INTERVAL_MS, PollLoop} from '../../lib/poll-loop.js';
import {schemaRange} from '../../lib/prefs-pages.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {extensionSchema, fakeTimers} from '../_harness.js';

function setup({fetch = () => Promise.resolve()} = {}) {
    const state = {ids: ['a'], late: ['b'], secs: 300, fetched: [], ticks: 0};
    const timers = fakeTimers();
    const loop = new PollLoop({
        timers,
        fetch: ids => {
            state.fetched.push(ids);
            return fetch();
        },
        getIds: () => state.ids,
        getLateIds: () => state.late,
        getIntervalSecs: () => state.secs,
        onTick: () => state.ticks++,
    });
    return {loop, timers, state};
}

describe('MIN_INTERVAL_MS', () => {
    it('is the lower bound the schema gives refresh-interval', () =>
        assertEqual(MIN_INTERVAL_MS, schemaRange(extensionSchema(), 'refresh-interval').lower * 1000));
});

describe('PollLoop', () => {
    it('fetches at the start and on every beat, the poll set read again', () => {
        const {loop, timers, state} = setup();
        loop.start();
        assertEqual(state.ticks, 0);
        state.ids = ['a', 'c'];
        timers.fire('seconds');
        assertDeepEqual(state.fetched, [['a'], ['a', 'c']]);
        assertEqual(state.ticks, 1);
        assertEqual(timers.live.size, 1);
    });

    it('rearm() replaces the timer with one of the new interval', () => {
        const {loop, timers, state} = setup();
        loop.start();
        state.secs = 600;
        loop.rearm();
        assertDeepEqual(timers.of('seconds').map(t => t.secs), [600]);
    });

    it('rearm() before the start arms nothing, and the start reads the new interval', () => {
        const {loop, timers, state} = setup();
        state.secs = 600;
        loop.rearm();
        assertEqual(timers.live.size, 0);
        loop.start();
        assertDeepEqual(timers.of('seconds').map(t => t.secs), [600]);
    });

    it('wake() fetches the late vendors alone, only while running', () => {
        const {loop, timers, state} = setup();
        loop.wake();
        assertDeepEqual(state.fetched, []);
        loop.start();
        const [timer] = timers.of('seconds');
        loop.wake();
        assertDeepEqual(state.fetched, [['a'], ['b']]);
        assertEqual(timers.of('seconds')[0], timer);
        loop.destroy();
        loop.wake();
        assertEqual(state.fetched.length, 2);
        assertEqual(timers.live.size, 0);
    });

    it('a failed fetch does not stop the beat', () => {
        const {loop, timers, state} = setup({fetch: () => Promise.reject(new Error('boom'))});
        loop.start();
        timers.fire('seconds');
        timers.fire('seconds');
        assertEqual(state.fetched.length, 3);
    });
});

system.exit(summary());
