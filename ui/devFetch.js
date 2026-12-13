import GLib from 'gi://GLib';

import {
    parseFakePcts, formatFakePcts, parseFakeErrorVendors, parseFakeDelayMs, parseFakeFlag, fakeResult, fakeHttpFailure,
    FAKE_PCT_ENV, FAKE_ERROR_ENV, FAKE_DELAY_ENV, FAKE_TREND_ENV,
} from '../lib/debug.js';
import {VENDOR_IDS} from '../lib/vendors.js';
import {parseFakeIncident, fakeIncident, FAKE_INCIDENT_ENV} from '../lib/incident.js';

// Runs a vendor fetch, reshaped by the dev overrides when set:
// AI_USAGEBAR_FAKE_PCT=<0..100> answers with a synthetic snapshot (and
// AI_USAGEBAR_FAKE_PCT_<KIND>=<0..100> sets one window kind, e.g. _WEEKLY,
// AI_USAGEBAR_FAKE_ELAPSED=<0..100> how much of each window has passed and
// AI_USAGEBAR_FAKE_TREND=1 seeds its usage trend),
// AI_USAGEBAR_FAKE_ERROR=<id[:stale]|*,...> fails those vendors' fetches,
// AI_USAGEBAR_FAKE_DELAY_MS=<ms> holds every fetch that long first and
// AI_USAGEBAR_FAKE_INCIDENT=<severity> answers every status page with an
// incident. Without FAKE_PCT a failed vendor's real fetch runs against an
// HTTP 503, so its own stale fallback and sidecars are exercised.
export class DevFetch {
    constructor() {
        this._fakePcts = parseFakePcts(name => GLib.getenv(name));
        this._fakeErrors = parseFakeErrorVendors(GLib.getenv(FAKE_ERROR_ENV), VENDOR_IDS);
        this._fakeDelayMs = parseFakeDelayMs(GLib.getenv(FAKE_DELAY_ENV));
        this._fakeTrend = parseFakeFlag(GLib.getenv(FAKE_TREND_ENV));
        this._fakeIncident = parseFakeIncident(GLib.getenv(FAKE_INCIDENT_ENV));
        this._delayIds = new Set();
        if (this._fakePcts !== null)
            console.log(`ai-usagebar: ${FAKE_PCT_ENV} ${formatFakePcts(this._fakePcts)}${this._fakeTrend ? ', seeded trend' : ''}, overriding usage fetch`);
        if (this._fakeErrors !== null)
            console.log(`ai-usagebar: ${FAKE_ERROR_ENV}=${[...this._fakeErrors].map(([id, f]) => `${id}:${f}`).join(',')}, failing those fetches`);
        if (this._fakeDelayMs !== null)
            console.log(`ai-usagebar: ${FAKE_DELAY_ENV}=${this._fakeDelayMs}, delaying every fetch`);
        if (this._fakeIncident !== null)
            console.log(`ai-usagebar: ${FAKE_INCIDENT_ENV}=${this._fakeIncident}, faking every status page`);
    }

    // Whether run() answers synthetic usage for `adapter`, never to be persisted.
    fakesUsage(adapter) {
        return this._fakePcts !== null && typeof adapter.fakeSnapshot === 'function';
    }

    // Whether the usage trend of fake data starts from a seeded line.
    seedsTrend(adapter) {
        return this._fakeTrend && this.fakesUsage(adapter);
    }

    async run(adapter, ctx) {
        if (this._fakeDelayMs !== null)
            await this._delay(this._fakeDelayMs);
        const failure = this._fakeErrors?.get(adapter.id) ?? null;
        if (this.fakesUsage(adapter))
            return fakeResult(failure, () => adapter.fakeSnapshot(this._fakePcts, new Date(), ctx.config));
        if (failure !== null)
            return adapter.fetchSnapshot({...ctx, http: () => Promise.resolve(fakeHttpFailure())});
        return adapter.fetchSnapshot(ctx);
    }

    // A status page lookup, or the fake incident when set.
    incident(page, run) {
        return this._fakeIncident !== null ? Promise.resolve(fakeIncident(page, this._fakeIncident)) : run();
    }

    _delay(ms) {
        return new Promise(resolve => {
            const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
                this._delayIds.delete(id);
                resolve();
                return GLib.SOURCE_REMOVE;
            });
            this._delayIds.add(id);
        });
    }

    // A pending delay never resolves: its fetch was dropped with the indicator.
    destroy() {
        for (const id of this._delayIds)
            GLib.Source.remove(id);
        this._delayIds.clear();
    }
}
