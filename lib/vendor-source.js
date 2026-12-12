// Where a vendor's data comes from: its fetch, its status page and the files of
// its cache directory, or the dev overrides (ui/devFetch.js) in their place.
// Pure: the HTTP call, the cache and the overrides are injected.
import {fetchIncident, incidentStatusLabel} from './incident.js';
import {emptyTrend, parseTrend, seedTrend, serializeTrend, TREND_FILE} from './trend.js';
import {getAdapter} from './vendors/registry.js';
import {errorResult, KEYRING_LOCKED} from './fetch-error.js';

export class VendorSource {
    // `isLocked(id)` tells whether the keyring holds a secret of the vendor locked.
    constructor({http, getenv, signal, devFetch, makeCache, isLocked, _, now}) {
        this._http = http;
        this._getenv = getenv;
        this._signal = signal;
        this._devFetch = devFetch;
        this._makeCache = makeCache;
        this._isLocked = isLocked;
        this._ = _;
        this._now = now;
        this._caches = new Map();       // vendor or status page cache id -> Cache
    }

    // One Cache per directory, kept for the controller's life.
    _cacheFor(id) {
        let cache = this._caches.get(id);
        if (!cache) {
            cache = this._makeCache(id);
            this._caches.set(id, cache);
        }
        return cache;
    }

    // Never rejects (ids come from enabledVendors(), so getAdapter and the
    // cache cannot throw), so every result is complete.
    fetch(id, config) {
        const adapter = getAdapter(id);
        const cache = this._cacheFor(adapter.id);
        // A faked vendor (dev overrides) needs no key.
        const locked = !this._devFetch.fakesUsage(adapter) && this._isLocked(id);
        const res = locked
            ? Promise.resolve({ok: false, kind: 'error', code: KEYRING_LOCKED})
            : this._devFetch.run(adapter, {config, cache, http: this._http, signal: this._signal, getenv: this._getenv});
        return Promise.all([
            res.catch(errorResult),
            this._fetchIncident(adapter, config).catch(() => null),
        ]).then(([res, incident]) => ({res, adapter, cache, config, incident}));
    }

    // Overlaps the usage fetch; its own 4 s timeout bounds the wait.
    _fetchIncident(adapter, config) {
        const page = adapter.statusPage;
        if (!config.providerStatus || !page)
            return Promise.resolve(null);
        return this._devFetch.incident(page, () => fetchIncident(page, {
            http: this._http,
            cache: this._cacheFor(page.cacheId),
            signal: this._signal,
            statusLabel: s => incidentStatusLabel(s, this._),
        }));
    }

    trendRows(id, snapshot) {
        return getAdapter(id).notifyRows(snapshot, {_: this._});
    }

    // Fake data starts from nothing (or a seeded line, with FAKE_TREND) rather
    // than mixing with real samples.
    readTrend(id, snapshot) {
        const adapter = getAdapter(id);
        if (this._devFetch.fakesUsage(adapter)) {
            return Promise.resolve(snapshot && this._devFetch.seedsTrend(adapter)
                ? seedTrend(this.trendRows(id, snapshot), this._now())
                : emptyTrend());
        }
        return this._cacheFor(id).readText(TREND_FILE).then(parseTrend);
    }

    writeTrend(id, trend) {
        if (this._devFetch.fakesUsage(getAdapter(id)))
            return Promise.resolve();
        return this._cacheFor(id).writeText(TREND_FILE, serializeTrend(trend));
    }

    destroy() {
        this._devFetch.destroy();
        this._caches.clear();
    }
}
