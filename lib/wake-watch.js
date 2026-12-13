// Tells when the machine is back: awake from a suspend, or online again. The
// poll timer does not count the time asleep, and a fetch that failed offline
// waits for the next tick, so the panel would keep an old reading for up to
// a whole interval. Pure: the network monitor (Gio.NetworkMonitor), the
// system bus (a Gio.DBusConnection, or null without one) and the timers are
// injected.
const LOGIND = 'org.freedesktop.login1';
const LOGIND_PATH = '/org/freedesktop/login1';
const NO_FLAGS = 0;

// A wake-up comes in bursts (logind, then each interface and route), and the
// network needs a moment to carry a request.
export const SETTLE_SECS = 5;

export class WakeWatch {
    constructor({monitor, bus = null, timers, onWake, settleSecs = SETTLE_SECS}) {
        this._monitor = monitor;
        this._bus = bus;
        this._timers = timers;
        this._onWake = onWake;
        this._settleSecs = settleSecs;
        this._timerId = null;

        this._networkId = monitor.connect('network-changed', (_monitor, available) => {
            if (available)
                this._queue();
        });
        // PrepareForSleep(false) is the resume. Offline, the network coming
        // back is the signal to wait for instead.
        this._sleepId = bus?.signal_subscribe(LOGIND, `${LOGIND}.Manager`, 'PrepareForSleep', LOGIND_PATH, null, NO_FLAGS,
            (_bus, _sender, _path, _iface, _signal, params) => {
                const [sleeping] = params.deepUnpack();
                if (!sleeping && monitor.network_available)
                    this._queue();
            }) ?? null;
    }

    // One call for a burst, once it has been quiet for the settle time.
    _queue() {
        if (this._timerId !== null)
            this._timers.remove(this._timerId);
        this._timerId = this._timers.seconds(this._settleSecs, () => {
            this._timerId = null;
            this._onWake();
            return false;
        });
    }

    destroy() {
        if (this._timerId !== null)
            this._timers.remove(this._timerId);
        this._timerId = null;
        this._monitor.disconnect(this._networkId);
        if (this._sleepId !== null)
            this._bus.signal_unsubscribe(this._sleepId);
        this._sleepId = null;
    }
}
