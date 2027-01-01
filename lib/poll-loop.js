// When the poll set is fetched: at the start, on every beat of the poll timer
// and on a wake-up. Pure: the timers and the fetch are injected.
import {warnOnFailure} from './log.js';

// The schema's lower bound of `refresh-interval`.
export const MIN_INTERVAL_MS = 300_000;
// A pause or a cache this long is over by the next poll at any interval; one
// of a whole interval still holds at that poll, and skips it.
export const UNDER_ONE_POLL_MS = MIN_INTERVAL_MS - 30_000;

export class PollLoop {
    // `fetch(ids)` answers a promise; `getIds()` is the poll set,
    // `getLateIds()` what a wake-up fetches; `onTick()` runs on every beat.
    constructor({timers, fetch, getIds, getLateIds, getIntervalSecs, onTick}) {
        this._timers = timers;
        this._fetch = fetch;
        this._getIds = getIds;
        this._getLateIds = getLateIds;
        this._getIntervalSecs = getIntervalSecs;
        this._onTick = onTick;
        this._started = false;
        this._timerId = null;
    }

    start() {
        this._started = true;
        this._run(this._getIds());
        this.rearm();
    }

    // Counts a whole interval from now, read again. Before start() there is
    // nothing to re-arm: a beat then would fetch before the keyring is read.
    rearm() {
        if (!this._started)
            return;
        this._stopTimer();
        this._timerId = this._timers.seconds(this._getIntervalSecs(), () => {
            this._run(this._getIds());
            this._onTick();
            return true;
        });
    }

    // Back from a suspend or an offline spell (lib/wake-watch.js): the late
    // vendors are fetched now, and the timer keeps its own beat.
    wake() {
        if (this._started)
            this._run(this._getLateIds());
    }

    _run(ids) {
        this._fetch(ids).catch(warnOnFailure('refresh'));
    }

    _stopTimer() {
        if (this._timerId !== null)
            this._timers.remove(this._timerId);
        this._timerId = null;
    }

    destroy() {
        this._started = false;
        this._stopTimer();
    }
}
