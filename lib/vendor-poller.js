// Every vendor's last FetchResult and when it was fetched, and the fetch
// slot that coalesces overlapping refreshes. Pure: the fetch itself (`run`)
// and what a result triggers (`onStart`, `onResult`) are injected.
import {FetchGuard} from './fetch-guard.js';
import {errorResult, loading, NETWORK} from './fetch-error.js';

// How soon a wake-up may ask again for a reading that came back stale.
export const RETRY_GAP_MS = 60_000;

export class VendorPoller {
    // `run(id)` answers `{res, ...}` (the rest reaches `onResult`);
    // `isPolled(id)` says whether a coalesced rerun is still wanted, `isEnabled(id)`
    // the same of one for changed settings.
    constructor({run, isPolled, isEnabled = () => true, onStart = () => {}, onResult = () => {}, now = () => Date.now()}) {
        this._run = run;
        this._isPolled = isPolled;
        this._isEnabled = isEnabled;
        this._onStart = onStart;
        this._onResult = onResult;
        this._now = now;
        this._guards = new Map();       // vendorId -> FetchGuard
        this._results = new Map();      // vendorId -> FetchResult
        this._fetchedAt = new Map();    // vendorId -> Date, pinned to the real fetch instant
        this._triedAt = new Map();      // vendorId -> ms, when the last fetch settled
        this._pendingAll = new Set();   // vendorIds whose coalesced rerun came from "Refresh all"
        this._pendingOutdated = new Set();  // vendorIds whose fetch in flight reads old settings
        this._destroyed = false;
    }

    result(id) {
        return this._results.get(id);
    }

    isBusy(id) {
        return this._guards.get(id)?.busy ?? false;
    }

    fetchedAt(id) {
        return this._fetchedAt.get(id);
    }

    // The most recent successful fetch among `ids`, or null.
    latestFetch(ids) {
        let latest = null;
        for (const id of ids) {
            const at = this._results.get(id)?.ok ? this._fetchedAt.get(id) : null;
            if (at && (latest === null || at > latest))
                latest = at;
        }
        return latest;
    }

    // [id, FetchResult] for every vendor with one.
    entries() {
        return [...this._results];
    }

    // The vendors of `ids` a wake-up should fetch (lib/wake-watch.js): one
    // with nothing, still loading or that could not be reached (a fetch that
    // failed offline with no cache), one last tried `maxAgeMs` ago (the poll timer slept), and a
    // stale one, at most once per RETRY_GAP_MS. A plain error waits for its tick.
    late(ids, maxAgeMs) {
        return ids.filter(id => {
            const res = this._results.get(id);
            if (!res || res.kind === 'loading' || res.code === NETWORK)
                return true;
            const sinceMs = this._now() - (this._triedAt.get(id) ?? 0);
            return sinceMs >= maxAgeMs || (res.ok && res.stale && sinceMs >= RETRY_GAP_MS);
        });
    }

    // A Loading… state for a vendor with nothing yet, so its card is never empty.
    seed(id) {
        if (!this._results.has(id))
            this._results.set(id, loading());
    }

    // One fetch for `id`, coalesced with any already in flight for it. `all`
    // (from "Refresh all") reruns a coalesced request even for a vendor no
    // longer polled, and reaches `onResult` so it can notify. `outdated` (the
    // settings the fetch in flight read have changed) reruns it alike, quietly.
    async refresh(id, {all = false, outdated = false} = {}) {
        if (this._destroyed)
            return;
        const guard = this._guardFor(id);
        if (!guard.begin()) {
            if (all)
                this._pendingAll.add(id);
            if (outdated)
                this._pendingOutdated.add(id);
            return;
        }

        this._onStart(id);
        let out;
        try {
            out = await this._run(id);
        } catch (e) {
            out = {res: errorResult(e)};
        }
        if (this._destroyed)
            return;

        const again = guard.end();
        this._results.set(id, out.res);
        this._triedAt.set(id, this._now());
        if (out.res.ok)
            this._fetchedAt.set(id, new Date(this._now() - out.res.cacheAgeMs));
        this._onResult(id, out, {all});

        // Any other rerun for a vendor no longer polled could only repaint from the TTL cache.
        const rerunAll = this._pendingAll.delete(id);
        const rerunOutdated = this._pendingOutdated.delete(id) && this._isEnabled(id);
        if (again && (rerunAll || rerunOutdated || this._isPolled(id)))
            await this.refresh(id, {all: rerunAll});
    }

    _guardFor(id) {
        let guard = this._guards.get(id);
        if (!guard) {
            guard = new FetchGuard();
            this._guards.set(id, guard);
        }
        return guard;
    }

    destroy() {
        this._destroyed = true;
        this._guards.clear();
        this._pendingAll.clear();
        this._pendingOutdated.clear();
        this._results.clear();
        this._fetchedAt.clear();
        this._triedAt.clear();
    }
}
