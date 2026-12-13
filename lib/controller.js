// What the extension knows and does between two enables: the config, the poll
// timer, every vendor's last result, its usage trend, status page incident and
// context scan. The fetches behind them are in lib/vendor-source.js, the scans
// in lib/context-store.js and the keyring's secrets in lib/secret-reader.js.
// Built once in enable(), so a panel move rebuilds only the view
// (ui/indicator.js), which repaints from here at once. Pure: the settings
// object, the timers, the HTTP call, the cache, the context scan, the notifier
// and the keyring are injected.
import {readConfig} from './config.js';
import {KEYRING_SECRETS, KEYRING_REVISION} from './secrets.js';
import {SecretReader} from './secret-reader.js';
import {refetchVendors} from './vendors.js';
import {
    normalizeActive, cycleVendor, enabledVendors, isPinnedMode, pollVendors,
} from './config-resolve.js';
import {VendorPoller} from './vendor-poller.js';
import {VendorSource} from './vendor-source.js';
import {ContextStore} from './context-store.js';
import {TrendStore} from './trend-store.js';
import {cardModel} from './card-model.js';
import {settingsEffects} from './settings-effect.js';
import {defaultTheme, withOverrides} from './theme.js';
import {getAdapter} from './vendors/registry.js';
import {displayResult} from './vendors/adapter-common.js';

// A rejected promise must never escape into a timeout callback or the event loop.
export function warnOnFailure(what) {
    return e => console.warn(`ai-usagebar: ${what} failed: ${e}`);
}

export class Controller {
    // `timers` is `{seconds(secs, fn), idle(fn), remove(id)}`, with `fn`
    // answering whether to run again; `signal` the Cancellable of every
    // request and scan; `devFetch` the dev overrides (ui/devFetch.js);
    // `secretStore` the keyring (lib/secret-store.js); `beforeFirstPoll(settings)`
    // runs once the secrets are read, on settings that see them.
    constructor({
        settings, timers, http, getenv, signal, devFetch, makeCache, scanSessions, scanActivity, isCancelled = () => false,
        secretStore = null, beforeFirstPoll = () => {},
        notifier, _ = s => s, ngettext = (s, p, n) => (n === 1 ? s : p), now = () => new Date(),
    }) {
        this._settings = settings;
        this._timers = timers;
        this._signal = signal;
        this._notifier = notifier;
        this._ = _;
        this._ngettext = ngettext;
        this._now = now;
        this._beforeFirstPoll = beforeFirstPoll;
        this._started = false;

        this._view = null;
        this._destroyed = false;
        this._pollTimerId = null;
        this._settingsIdleId = null;
        this._pendingKeys = new Set();

        this._secrets = new SecretReader({
            settings, getenv, store: secretStore,
            onRead: () => {
                this._config = this._readConfig();
            },
        });
        this._config = this._readConfig();
        this._activeId = normalizeActive(this._config);
        this._pollIds = pollVendors(this._config);
        this._rebuildTheme();

        this._source = new VendorSource({
            http, getenv, signal, devFetch, makeCache, _, now, isLocked: id => this._secrets.isLockedFor(id),
        });
        this._poller = new VendorPoller({
            run: id => this._source.fetch(id, this._config),
            isPolled: id => this._pollIds.includes(id),
            onStart: id => this._view?.onBusy?.(id, true),
            onResult: (id, out, {all}) => this._onVendorResult(id, out, all),
        });
        this._context = new ContextStore({
            scanSessions, scanActivity, signal, isCancelled,
            isOn: () => !this._destroyed && this._config.context.enabled,
            onChange: id => this._view?.onVendorChanged?.(id),
        });
        this._incidents = new Map();    // vendorId -> status page incident, or null
        this._trends = new TrendStore({
            load: (id, snapshot) => this._source.readTrend(id, snapshot),
            save: (id, trend) => this._source.writeTrend(id, trend),
            rowsOf: (id, snapshot) => this._source.trendRows(id, snapshot),
            isOn: () => !this._destroyed && this._config.usageTrend,
            onChange: id => this._view?.onVendorChanged?.(id),
            now: this._now,
        });

        // Seed the polled vendors with a Loading… state so their cards are
        // never empty before the first fetch lands.
        for (const id of this._pollIds)
            this._poller.seed(id);

        this._settingsId = settings.connect('changed', (s, key) => this._onSettingsChanged(s, key));
    }

    get config() {
        return this._config;
    }

    get theme() {
        return this._theme;
    }

    get activeId() {
        return this._activeId;
    }

    get pollIds() {
        return this._pollIds;
    }

    enabledIds() {
        return enabledVendors(this._config);
    }

    // The view the controller reports to; one at a time. A result landing
    // with none only updates the state the next view paints from.
    attach(view) {
        this._view = view;
    }

    detach(view) {
        if (this._view === view)
            this._view = null;
    }

    // Moves plain-text secrets into the keyring and reads it, then the first
    // poll and the poll timer: a card never shows "no API key" for a key the
    // keyring was about to give.
    start() {
        const migrated = this._secrets.migrate().catch(warnOnFailure('keyring migration'));
        return migrated.then(() => this._secrets.load()).catch(warnOnFailure('keyring read')).then(() => {
            if (this._destroyed)
                return;
            this._started = true;
            this._beforeFirstPoll(this._secrets.view());
            this._refresh().catch(warnOnFailure('refresh'));
            this._rearmPollTimer(this._config.refreshIntervalSecs);
        });
    }

    // Back from a suspend or an offline spell (lib/wake-watch.js): the late
    // vendors are fetched now, and the poll timer keeps its own beat.
    wake() {
        if (!this._started || this._destroyed)
            return;
        const late = this._poller.late(this._pollIds, this._config.refreshIntervalSecs * 1000);
        this._refresh(late).catch(warnOnFailure('refresh'));
    }

    refresh(id, {all = false} = {}) {
        return this._poller.refresh(id, {all});
    }

    async refreshAll() {
        await Promise.all(this.enabledIds().map(id => this._poller.refresh(id, {all: true})));
    }

    // The settings change comes back through _onSettingsChanged.
    setActiveVendor(id) {
        this._settings.set_string('active-vendor', id);
    }

    // A scroll by `delta` (+1 up, -1 down): the vendor it selects, already
    // written, or null when it selects none (pinned, fewer than two vendors).
    cycleActive(delta) {
        // Read fresh: the last scroll's active-vendor write is applied from an
        // idle, so this._config may still name the vendor before it.
        const config = this._readConfig();
        const enabled = enabledVendors(config);
        if (enabled.length < 2 || isPinnedMode(config))
            return null;
        const active = normalizeActive(config);
        const next = cycleVendor(enabled, active, delta);
        if (next === active)
            return null;
        this.setActiveVendor(next);
        return next;
    }

    // A click on a segment selects its vendor at once; the settings write
    // follows.
    focusVendor(id) {
        if (id === null || id === this._activeId)
            return;
        this._activeId = id;
        this.setActiveVendor(id);
    }

    // The poller's result with the vendor's display settings applied.
    shownResult(id) {
        const res = this._poller.result(id);
        return res ? displayResult(getAdapter(id), res, this._config) : res;
    }

    // The most recent successful fetch among `ids`, or null.
    latestFetch(ids) {
        return this._poller.latestFetch(ids);
    }

    // What a vendor's popup card shows (lib/card-model.js).
    cardView(id) {
        return cardModel(this.shownResult(id), {
            adapter: getAdapter(id),
            now: this._now(),
            fetchedAt: this._poller.fetchedAt(id) ?? null,
            theme: this._theme,
            sessions: this._context.sessions(id),
            activity: this._context.activity(id),
            tooltipFormat: this._config.tooltipFormat,
            trend: this._config.usageTrend ? this._trends.get(id) : null,
            incident: this._config.providerStatus ? this._incidents.get(id) ?? null : null,
            _: this._,
            ngettext: this._ngettext,
        });
    }

    _clearSource(field) {
        if (this[field]) {
            this._timers.remove(this[field]);
            this[field] = null;
        }
    }

    _rearmPollTimer(secs) {
        this._clearSource('_pollTimerId');
        this._pollTimerId = this._timers.seconds(secs, () => {
            this._refresh().catch(warnOnFailure('refresh'));
            this._view?.onUpdateDue?.();
            return true;
        });
    }

    // Keys changed in one main-loop turn (a reset writes every key) are applied
    // once, from an idle.
    _onSettingsChanged(settings, key) {
        if (this._destroyed)
            return;

        // A primary-vendor change forces active := primary. The set_string re-enters
        // this handler as key='active-vendor'; GSettings emits nothing for an
        // unchanged value, so there is no recursion.
        if (key === KEYRING_SECRETS || key === KEYRING_REVISION) {
            if (this._started)
                this._reloadSecrets();
            return;
        }

        if (key === 'primary-vendor') {
            const primary = settings.get_string('primary-vendor');
            if (settings.get_string('active-vendor') !== primary)
                this.setActiveVendor(primary);
        }

        this._pendingKeys.add(key);
        this._settingsIdleId ??= this._timers.idle(() => {
            this._settingsIdleId = null;
            this._applySettings();
            return false;
        });
    }

    _applySettings() {
        const keys = [...this._pendingKeys];
        const effects = settingsEffects(keys);
        this._pendingKeys.clear();
        const trendWasOn = this._config.usageTrend;
        this._config = this._readConfig();
        // Off forgets the readings: on again must not show the old counts.
        if (!this._config.context.enabled)
            this._context.clear();
        if (effects.interval)
            this._rearmPollTimer(this._config.refreshIntervalSecs);
        if (effects.updateCheck)
            this._view?.onUpdateDue?.();
        if (!effects.sync)
            return;

        // A vendor that joined the poll set (scroll write, primary sync, a pin, or a
        // disable that bumped the fallback) is fetched now; a cache-warm revisit
        // skips the network via the 60s TTL.
        // So is a polled vendor whose reading a changed key made wrong
        // (`refetchOn`): its own fetch tells the cached one apart.
        const added = this._syncTargets(this._config);
        const changed = refetchVendors(keys).filter(id => this._pollIds.includes(id));
        for (const id of new Set([...added, ...changed]))
            this._poller.refresh(id).catch(warnOnFailure('refresh'));
        if (effects.rebuildTheme)
            this._rebuildTheme();
        if (!this._config.providerStatus)
            this._incidents.clear();
        if (!this._config.usageTrend)
            this._trends.clear();
        else if (!trendWasOn)
            this._trends.loadAll(this.enabledIds().filter(id => this._poller.result(id)?.ok));
        this._view?.onRepaint?.();
    }

    // Re-resolve the active vendor and the poll set from `config`, and have the
    // view follow; returns the ids that joined the poll set.
    _syncTargets(config) {
        const activeId = normalizeActive(config);
        const activeChanged = activeId !== this._activeId;
        this._activeId = activeId;
        const before = this._pollIds;
        this._pollIds = pollVendors(config);

        const added = this._pollIds.filter(id => !before.includes(id));
        for (const id of added)
            this._poller.seed(id);
        this._view?.onSync?.({added, activeChanged});
        return added;
    }

    // The config is kept current by the `changed` signal (_applySettings), so
    // a tick does not read it again.
    async _refresh(ids = this._pollIds) {
        // A locked keyring may have been unlocked since.
        if (this._secrets.isUnsettled)
            await this._secrets.load();
        await Promise.all(ids.map(id => this._poller.refresh(id)));
    }

    _readConfig() {
        return readConfig(this._secrets.view());
    }

    // The preferences changed a secret: read them again and repaint. The new
    // key is used from the next poll, as a changed inline key always was.
    _reloadSecrets() {
        this._secrets.load().then(() => this._view?.onRepaint?.()).catch(warnOnFailure('keyring read'));
    }

    // A fresh result notifies only while its vendor is still polled (or when
    // "Refresh all" asked for it), so one scrolled away from mid-fetch stays quiet.
    _onVendorResult(id, {res, adapter, cache, config, incident}, all) {
        this._view?.onBusy?.(id, false);
        this._incidents.set(id, incident);
        this._context.update(adapter, res, config).catch(warnOnFailure('context scan'));
        const polled = this._pollIds.includes(id);
        if (all || polled) {
            this._notifier.maybeNotify(adapter, cache, displayResult(adapter, res, config), config,
                this._config.usageTrend ? this._trends.get(id) : null).catch(warnOnFailure('notification'));
        }
        // The live config: the option may have been turned off mid-fetch.
        if (res.ok && this._config.usageTrend)
            this._trends.update(id, !res.stale && res.cacheAgeMs === 0 ? res.snapshot : null);
        if ((all || polled) && !res.ok && res.kind === 'error')
            console.warn(`ai-usagebar: ${adapter.errorText(res)}`);
        try {
            this._view?.onVendorChanged?.(id);
        } catch (e) {
            console.warn(`ai-usagebar: render failed: ${e}`);
        }
    }

    // The state of a session changes in seconds and a refresh comes every few
    // minutes, so the view asks again when the popup opens.
    rescanActivity() {
        if (this._destroyed || !this._config.context.enabled)
            return Promise.resolve();
        const shown = this.enabledIds().filter(id => this._poller.result(id)?.ok);
        return this._context.rescanActivity(shown.map(getAdapter), this._config);
    }

    _rebuildTheme() {
        this._theme = withOverrides(defaultTheme(), this._config.colors);
    }

    // Releases every source, handler and request it started.
    destroy() {
        this._destroyed = true;
        this._view = null;
        this._clearSource('_pollTimerId');
        this._clearSource('_settingsIdleId');
        this._settings.disconnect(this._settingsId);
        this._signal.cancel();
        this._source.destroy();
        this._poller.destroy();
        this._trends.destroy();
        this._context.clear();
        this._incidents.clear();
        this._secrets.destroy();
        this._settings = null;
        this._notifier = null;
    }
}
