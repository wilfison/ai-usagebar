import system from 'system';

import {WakeWatch, SETTLE_SECS} from '../../lib/wake-watch.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

function fakeMonitor(available = true) {
    const handlers = new Map();
    let next = 1;
    return {
        network_available: available,
        handlers,
        connect(signal, fn) {
            handlers.set(next, {signal, fn});
            return next++;
        },
        disconnect: id => handlers.delete(id),
        change(isAvailable) {
            this.network_available = isAvailable;
            for (const h of handlers.values())
                h.fn(this, isAvailable);
        },
    };
}

function fakeBus() {
    const subs = new Map();
    let next = 1;
    return {
        subs,
        signal_subscribe(sender, iface, member, path, arg0, flags, fn) {
            subs.set(next, {sender, iface, member, path, arg0, flags, fn});
            return next++;
        },
        signal_unsubscribe: id => subs.delete(id),
        sleep(sleeping) {
            for (const s of subs.values())
                s.fn(this, s.sender, s.path, s.iface, s.member, {deepUnpack: () => [sleeping]});
        },
    };
}

function fakeTimers() {
    const live = new Map();
    let next = 1;
    return {
        live,
        seconds(secs, fn) {
            live.set(next, {secs, fn});
            return next++;
        },
        remove: id => live.delete(id),
        fire() {
            for (const [id, t] of [...live]) {
                if (!t.fn())
                    live.delete(id);
            }
        },
    };
}

function setup({available = true, withBus = true} = {}) {
    const monitor = fakeMonitor(available);
    const bus = withBus ? fakeBus() : null;
    const timers = fakeTimers();
    let wakes = 0;
    const watch = new WakeWatch({monitor, bus, timers, onWake: () => wakes++});
    return {watch, monitor, bus, timers, wakes: () => wakes};
}

describe('WakeWatch', () => {
    it('listens to logind for the resume', () => {
        const {bus} = setup();
        const [sub] = [...bus.subs.values()];
        assertDeepEqual([sub.sender, sub.iface, sub.member, sub.path, sub.arg0, sub.flags],
            ['org.freedesktop.login1', 'org.freedesktop.login1.Manager', 'PrepareForSleep', '/org/freedesktop/login1', null, 0]);
    });

    it('wakes once the network is back, after the settle time', () => {
        const {monitor, timers, wakes} = setup({available: false});
        monitor.change(true);
        assertEqual(wakes(), 0);
        assertDeepEqual([...timers.live.values()].map(t => t.secs), [SETTLE_SECS]);
        timers.fire();
        assertEqual(wakes(), 1);
        assertEqual(timers.live.size, 0);
    });

    it('a network that went away wakes nothing', () => {
        const {monitor, timers} = setup();
        monitor.change(false);
        assertEqual(timers.live.size, 0);
    });

    it('wakes on a resume while online', () => {
        const {bus, timers, wakes} = setup();
        bus.sleep(false);
        timers.fire();
        assertEqual(wakes(), 1);
    });

    it('going to sleep wakes nothing', () => {
        const {bus, timers} = setup();
        bus.sleep(true);
        assertEqual(timers.live.size, 0);
    });

    it('a resume while offline waits for the network', () => {
        const {bus, monitor, timers, wakes} = setup({available: false});
        bus.sleep(false);
        assertEqual(timers.live.size, 0);
        monitor.change(true);
        timers.fire();
        assertEqual(wakes(), 1);
    });

    it('a burst of signals is one wake, timed from the last', () => {
        const {bus, monitor, timers, wakes} = setup();
        bus.sleep(false);
        monitor.change(true);
        monitor.change(true);
        assertEqual(timers.live.size, 1);
        timers.fire();
        assertEqual(wakes(), 1);
        monitor.change(true);
        timers.fire();
        assertEqual(wakes(), 2);
    });

    it('works without a system bus', () => {
        const {watch, monitor, timers, wakes} = setup({withBus: false});
        monitor.change(true);
        timers.fire();
        assertEqual(wakes(), 1);
        watch.destroy();
    });

    it('destroy releases the timer, the handler and the subscription', () => {
        const {watch, bus, monitor, timers, wakes} = setup();
        monitor.change(true);
        watch.destroy();
        assertEqual(timers.live.size, 0);
        assertEqual(monitor.handlers.size, 0);
        assertEqual(bus.subs.size, 0);
        assertEqual(wakes(), 0);
    });
});

system.exit(summary());
