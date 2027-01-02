// What is known of every vendor: its last result, usage trend, status page
// incident and context scan, and what a fresh result sets off (a notification,
// a trend sample, a scan). The fetches are in lib/vendor-source.js, the scans
// in lib/context-store.js. Pure: the HTTP call, the cache, the scans and the
// notifier are injected.
import {cardModel} from './card-model.js';
import {isEnabled} from './config-resolve.js';
import {ContextStore} from './context-store.js';
import {warnOnFailure} from './log.js';
import {TrendStore} from './trend-store.js';
import {VendorPoller} from './vendor-poller.js';
import {VendorSource} from './vendor-source.js';
import {displayResult} from './vendors/adapter-common.js';
import {getAdapter} from './vendors/registry.js';
import {refetchVendors} from './vendors.js';

export class VendorStore {
    // `getConfig()` answers the live config, `isPolled(id)` whether the vendor
    // is in the poll set, `isLocked(id)` whether the keyring holds its secret
    // locked; `onBusy(id, busy)` and `onChange(id)` hear of a fetch and of
    // anything new to paint.
    constructor({
        http, getenv, signal, devFetch, makeCache, scanSessions, scanActivity, isCancelled = () => false,
        notifier, _ = s => s, ngettext = (s, p, n) => (n === 1 ? s : p), now = () => new Date(),
        getConfig, isPolled, isLocked, onBusy, onChange,
    }) {
        this._notifier = notifier;
        this._ = _;
        this._ngettext = ngettext;
        this._now = now;
        this._getConfig = getConfig;
        this._isPolled = isPolled;
        this._onBusy = onBusy;
        this._onChange = onChange;
        this._destroyed = false;

        this._source = new VendorSource({http, getenv, signal, devFetch, makeCache, isLocked, _, now});
        this._poller = new VendorPoller({
            run: id => this._source.fetch(id, getConfig()),
            isPolled,
            isEnabled: id => isEnabled(getConfig(), id),
            onStart: id => onBusy(id, true),
            onResult: (id, out, {all}) => this._onResult(id, out, all),
        });
        this._context = new ContextStore({
            scanSessions, scanActivity, signal, isCancelled, onChange,
            isOn: () => !this._destroyed && getConfig().context.enabled,
        });
        this._trends = new TrendStore({
            load: (id, snapshot) => this._source.readTrend(id, snapshot),
            save: (id, trend) => this._source.writeTrend(id, trend),
            rowsOf: (id, snapshot) => this._source.trendRows(id, snapshot),
            isOn: () => getConfig().usageTrend,
            onChange, now,
        });
        this._outdated = new Set();     // vendorIds whose reading a changed key made wrong
        this._incidents = new Map();    // vendorId -> status page incident, or null
    }

    // A Loading… state, so a card is never empty before its first fetch lands.
    seed(ids) {
        for (const id of ids)
            this._poller.seed(id);
    }

    refresh(id, opts) {
        return this._poller.refresh(id, opts);
    }

    isBusy(id) {
        return this._poller.isBusy(id);
    }

    late(ids) {
        return this._poller.late(ids, this._getConfig().refreshIntervalSecs * 1000);
    }

    // The poller's result with the vendor's display settings applied.
    shownResult(id) {
        const res = this._poller.result(id);
        return res ? displayResult(getAdapter(id), res, this._getConfig()) : res;
    }

    latestFetch(ids) {
        return this._poller.latestFetch(ids);
    }

    // What a vendor's card shows (lib/card-model.js), without the Claude Code
    // sessions when `sessions` is false.
    cardView(id, theme, {sessions = true} = {}) {
        const config = this._getConfig();
        return cardModel(this.shownResult(id), {
            adapter: getAdapter(id),
            now: this._now(),
            fetchedAt: this._poller.fetchedAt(id) ?? null,
            // One late or missed poll is not worth a warning, two are.
            maxAgeMs: 2 * config.refreshIntervalSecs * 1000,
            theme,
            sessions: sessions ? this._context.sessions(id) : null,
            activity: sessions ? this._context.activity(id) : null,
            tooltipFormat: config.tooltipFormat,
            trend: config.usageTrend ? this._trends.get(id) : null,
            incident: config.providerStatus ? this._incidents.get(id) ?? null : null,
            _: this._,
            ngettext: this._ngettext,
        });
    }

    // The vendors of `ids` (the enabled ones) to fetch now that `keys` changed:
    // their reading is wrong (refetchVendors()), polled or only shown in a card,
    // or they are polled and their status page was not asked while it was off.
    // A vendor that is off is remembered, and answered once it is on again.
    outdatedBy(keys, ids) {
        for (const id of refetchVendors(keys))
            this._outdated.add(id);
        const refetch = ids.filter(id => this._outdated.delete(id));
        const statusOn = keys.includes('provider-status') && this._getConfig().providerStatus;
        return ids.filter(id => (refetch.includes(id) && (this._isPolled(id) || this.isAsked(id))) ||
            (statusOn && this._isPolled(id) && getAdapter(id).statusPage !== null));
    }

    // Whether `id` was fetched, or is being: "Loading…" alone is no fetch.
    isAsked(id) {
        const res = this._poller.result(id);
        return this.isBusy(id) || Boolean(res && res.kind !== 'loading');
    }

    // The settings changed: an option now off forgets its readings (on again
    // must not show the old ones), and the trend on loads the saved lines of
    // `ids` it does not hold yet.
    applyOptions(ids) {
        const config = this._getConfig();
        if (!config.context.enabled)
            this._context.clear();
        if (!config.providerStatus)
            this._incidents.clear();
        if (!config.usageTrend)
            this._trends.clear();
        else
            this._trends.loadAll(this._withData(ids));
    }

    // The state of a session changes in seconds and a refresh comes every few
    // minutes, so the view asks again when the popup opens.
    rescanActivity(ids) {
        const config = this._getConfig();
        if (!config.context.enabled)
            return Promise.resolve();
        return this._context.rescanActivity(this._withData(ids).map(getAdapter), config);
    }

    _withData(ids) {
        return ids.filter(id => this._poller.result(id)?.ok);
    }

    // A fresh result notifies only while its vendor is still polled (or when
    // "Refresh all" asked for it), so one scrolled away from mid-fetch stays quiet.
    _onResult(id, {res, adapter, cache, config, incident}, all) {
        this._onBusy(id, false);
        // The live config: an option may have been turned off mid-fetch.
        const {usageTrend, providerStatus} = this._getConfig();
        this._incidents.set(id, providerStatus ? incident : null);
        this._context.update(adapter, res, config).catch(warnOnFailure('context scan'));
        if (all || this._isPolled(id)) {
            this._notifier.maybeNotify(adapter, cache, displayResult(adapter, res, config), config,
                usageTrend ? this._trends.get(id) : null).catch(warnOnFailure('notification'));
            if (!res.ok && res.kind === 'error')
                // Never the provider's words (`detail`): they can name the account.
                console.warn(`ai-usagebar: ${res.message ?? adapter.errorText({...res, detail: ''})}`);
        }
        if (res.ok && usageTrend)
            this._trends.update(id, res.fromNetwork ? res.snapshot : null);
        try {
            this._onChange(id);
        } catch (e) {
            console.warn(`ai-usagebar: render failed: ${e}`);
        }
    }

    destroy() {
        this._destroyed = true;
        this._source.destroy();
        this._poller.destroy();
        this._trends.destroy();
        this._context.clear();
        this._incidents.clear();
        this._outdated.clear();
        this._notifier = null;
    }
}
