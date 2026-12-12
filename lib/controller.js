// What the extension knows and does between two enables: the config, the poll
// timer, every vendor's last result, its usage trend, status page incident and
// context scan, and the fetches behind them. Built once in enable(), so a panel
// move rebuilds only the view (ui/indicator.js), which repaints from here at
// once. Pure: the settings object, the timers, the HTTP call, the cache, the
// context scan, the notifier and the keyring are injected.
import {readConfig} from './config.js';
import {secretSettings, lockedSecrets, envKeyOf, migrateSecrets, KEYRING_SECRETS, KEYRING_REVISION} from './secrets.js';
import {vendorOf, refetchVendors} from './vendors.js';
import {
    normalizeActive, cycleVendor, enabledVendors, isPinnedMode, pollVendors,
} from './config-resolve.js';
import {VendorPoller} from './vendor-poller.js';
import {TrendStore} from './trend-store.js';
import {cardModel} from './card-model.js';
import {settingsEffects} from './settings-effect.js';
import {defaultTheme, withOverrides} from './theme.js';
import {fetchIncident, incidentStatusLabel} from './incident.js';
import {emptyTrend, parseTrend, seedTrend, serializeTrend, TREND_FILE} from './trend.js';
import {noActivity} from './context/activity.js';
import {getAdapter} from './vendors/registry.js';
import {displayResult} from './vendors/adapter-common.js';
import {errorResult, KEYRING_LOCKED} from './fetch-error.js';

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
        settings, timers, http, getenv, signal, devFetch, makeCache, scanSessions, isCancelled = () => false,
        scanActivity = () => Promise.resolve(noActivity()),
        secretStore = null, beforeFirstPoll = () => {},
        notifier, _ = s => s, ngettext = (s, p, n) => (n === 1 ? s : p), now = () => new Date(),
    }) {
        this._settings = settings;
        this._timers = timers;
        this._http = http;
        this._getenv = getenv;
        this._signal = signal;
        this._devFetch = devFetch;
        this._makeCache = makeCache;
        this._scanSessions = scanSessions;
        this._scanActivity = scanActivity;
        this._isCancelled = isCancelled;
        this._notifier = notifier;
        this._ = _;
        this._ngettext = ngettext;
        this._now = now;
        this._secretStore = secretStore;
        this._beforeFirstPoll = beforeFirstPoll;
        // The keyring's secrets, in memory only; and those it holds locked.
        this._secrets = new Map();
        this._locked = new Set();
        // Secrets the last read could not settle (locked, or the keyring not
        // answering), read again on each tick; and a counter so an older
        // read landing late never replaces a newer one.
        this._unsettled = new Set();
        this._secretsGen = 0;
        this._started = false;

        this._view = null;
        this._destroyed = false;
        this._pollTimerId = null;
        this._settingsIdleId = null;
        this._pendingKeys = new Set();

        this._config = this._readConfig();
        this._activeId = normalizeActive(this._config);
        this._pollIds = pollVendors(this._config);
        this._rebuildTheme();

        this._poller = new VendorPoller({
            run: id => this._fetchVendor(id),
            isPolled: id => this._pollIds.includes(id),
            onStart: id => this._view?.onBusy?.(id, true),
            onResult: (id, out, {all}) => this._onVendorResult(id, out, all),
        });
        this._sessions = new Map();     // vendorId -> last context scan, for adapters with contextSessions
        this._activity = new Map();     // vendorId -> its working and waiting sessions
        this._activityScan = null;
        this._activityReads = new Map(); // vendorId -> its newest read, so an older one landing late is dropped
        this._incidents = new Map();    // vendorId -> status page incident, or null
        this._caches = new Map();       // vendor or status page cache id -> Cache
        this._trends = new TrendStore({
            load: (id, snapshot) => this._readTrend(id, snapshot),
            save: (id, trend) => (this._devFetch.fakesUsage(getAdapter(id))
                ? Promise.resolve()
                : this._cacheFor(id).writeText(TREND_FILE, serializeTrend(trend))),
            rowsOf: (id, snapshot) => getAdapter(id).notifyRows(snapshot, {_: this._}),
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
        const migrated = this._secretStore
            ? migrateSecrets(this._settings, this._secretStore).catch(warnOnFailure('keyring migration'))
            : Promise.resolve();
        return migrated.then(() => this._loadSecrets()).catch(warnOnFailure('keyring read')).then(() => {
            if (this._destroyed)
                return;
            this._started = true;
            this._beforeFirstPoll(this._secretView());
            this._refresh().catch(warnOnFailure('refresh'));
            this._rearmPollTimer(this._config.refreshIntervalSecs);
        });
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
        let latest = null;
        for (const id of ids) {
            const at = this._poller.result(id)?.ok ? this._poller.fetchedAt(id) : null;
            if (at && (latest === null || at > latest))
                latest = at;
        }
        return latest;
    }

    // What a vendor's popup card shows (lib/card-model.js).
    cardView(id) {
        return cardModel(this.shownResult(id), {
            adapter: getAdapter(id),
            now: this._now(),
            fetchedAt: this._poller.fetchedAt(id) ?? null,
            theme: this._theme,
            sessions: this._sessionsFor(id),
            activity: this._activityFor(id),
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
        if (!this._config.context.enabled) {
            this._sessions.clear();
            this._activity.clear();
            this._activityReads.clear();
        }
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
    async _refresh() {
        // A locked keyring may have been unlocked since.
        if (this._unsettled.size > 0)
            await this._loadSecrets();
        await Promise.all(this._pollIds.map(id => this._poller.refresh(id)));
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
    // cache cannot throw), so every result reaching _onVendorResult is complete.
    _fetchVendor(id) {
        const adapter = getAdapter(id);
        const cache = this._cacheFor(adapter.id);
        const config = this._config;
        // A faked vendor (dev overrides) needs no key.
        const locked = !this._devFetch.fakesUsage(adapter) && this._lockedFor(id);
        const res = locked
            ? Promise.resolve({ok: false, kind: 'error', code: KEYRING_LOCKED})
            : this._devFetch.run(adapter, {config, cache, http: this._http, signal: this._signal, getenv: this._getenv});
        return Promise.all([
            res.catch(errorResult),
            this._fetchIncident(adapter, config).catch(() => null),
        ]).then(([res, incident]) => ({res, adapter, cache, config, incident}));
    }

    _readConfig() {
        return readConfig(this._secretView());
    }

    // The settings with the keyring's values laid over the secret keys.
    _secretView() {
        return secretSettings(this._settings, this._secrets);
    }

    // Whether a secret this vendor reads is locked in the keyring, with no
    // environment variable set in its place.
    _lockedFor(id) {
        const schema = this._settings.settings_schema;
        const envValue = key => {
            const envKey = envKeyOf(key);
            const name = schema.has_key(envKey) ? this._settings.get_string(envKey) : '';
            return name ? this._getenv(name) : null;
        };
        return lockedSecrets(vendorOf(id)?.secrets ?? [], this._locked, envValue).length > 0;
    }

    // Reads every secret `keyring-secrets` lists. A listed one the keyring
    // no longer has reads as unset (the vendor's own "no API key"); one it
    // cannot answer for now (locked, not answering) keeps the value already
    // read, and is read again on the next tick.
    async _loadSecrets() {
        if (this._destroyed)
            return;
        const gen = ++this._secretsGen;
        const store = this._secretStore;
        const names = store ? this._settings.get_strv(KEYRING_SECRETS) : [];
        const results = await Promise.all(names.map(async key => [key, await store.lookup(key)]));
        if (this._destroyed || gen !== this._secretsGen)
            return;
        const secrets = new Map();
        const locked = new Set();
        const unsettled = new Set();
        for (const [key, r] of results) {
            if (r.state === 'ok') {
                secrets.set(key, r.value);
            } else if (r.state !== 'missing') {
                unsettled.add(key);
                if (this._secrets.has(key))
                    secrets.set(key, this._secrets.get(key));
                else if (r.state === 'locked')
                    locked.add(key);
            }
        }
        this._secrets = secrets;
        this._locked = locked;
        this._unsettled = unsettled;
        this._config = this._readConfig();
    }

    // The preferences changed a secret: read them again and repaint. The new
    // key is used from the next poll, as a changed inline key always was.
    _reloadSecrets() {
        this._loadSecrets().then(() => this._view?.onRepaint?.()).catch(warnOnFailure('keyring read'));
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

    // A fresh result notifies only while its vendor is still polled (or when
    // "Refresh all" asked for it), so one scrolled away from mid-fetch stays quiet.
    _onVendorResult(id, {res, adapter, cache, config, incident}, all) {
        this._view?.onBusy?.(id, false);
        this._incidents.set(id, incident);
        this._maybeScanContext(adapter, res, config).catch(warnOnFailure('context scan'));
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

    // Fake data starts from nothing (or a seeded line, with FAKE_TREND) rather
    // than mixing with real samples.
    _readTrend(id, snapshot) {
        const adapter = getAdapter(id);
        if (this._devFetch.fakesUsage(adapter)) {
            return Promise.resolve(snapshot && this._devFetch.seedsTrend(adapter)
                ? seedTrend(adapter.notifyRows(snapshot, {_: this._}), this._now())
                : emptyTrend());
        }
        return this._cacheFor(id).readText(TREND_FILE).then(parseTrend);
    }

    // Turning the option off hides the sessions at once, before any refresh.
    _sessionsFor(id) {
        return this._config.context.enabled ? this._sessions.get(id) ?? null : null;
    }

    _activityFor(id) {
        return this._config.context.enabled ? this._activity.get(id) ?? null : null;
    }

    // The state of a session changes in seconds and a refresh comes every few
    // minutes, so the view asks again when the popup opens. One read at a time.
    rescanActivity() {
        if (this._destroyed || !this._config.context.enabled)
            return Promise.resolve();
        this._activityScan ??= Promise.all(this.enabledIds()
            .map(getAdapter)
            .filter(adapter => this._poller.result(adapter.id)?.ok)
            .map(adapter => this._readActivity(adapter, this._config)))
            .finally(() => {
                this._activityScan = null;
            });
        return this._activityScan;
    }

    // Never rejects; the view is told only when a count moved. A refresh and
    // the popup may read at once: only the read started last is kept.
    async _readActivity(adapter, config) {
        const {id} = adapter;
        const dir = adapter.activityDir(config);
        if (dir === null)
            return;
        const read = {};
        this._activityReads.set(id, read);
        let activity;
        try {
            activity = await this._scanActivity({dir, cancellable: this._signal});
        } catch (e) {
            if (!this._isCancelled(e))
                console.warn(`ai-usagebar: session activity scan failed: ${e}`);
            return;
        }
        if (this._destroyed || this._activityReads.get(id) !== read || !this._config.context.enabled)
            return;
        const before = this._activity.get(id) ?? noActivity();
        this._activity.set(id, activity);
        if (before.working !== activity.working || before.waiting !== activity.waiting)
            this._view?.onVendorChanged?.(id);
    }

    // Once per refresh, and only while the option is on: an errored entry
    // gets no sessions, and nothing is read from disk when it is off.
    async _maybeScanContext(adapter, res, config) {
        const {id} = adapter;
        if (!config.context.enabled || !res.ok) {
            this._sessions.delete(id);
            this._activity.delete(id);
            // A read still in flight must not bring the counts back.
            this._activityReads.delete(id);
            return;
        }
        // Each capability gates its own read: activityDir there, contextSessions here.
        await this._readActivity(adapter, config);
        if (!adapter.contextSessions)
            return;
        try {
            const scan = await this._scanSessions({
                root: config.context.projectsPath,
                modelWindows: config.context.modelWindows,
                defaultWindow: config.context.windowTokens,
                cancellable: this._signal,
            });
            // Turned off mid-scan: the cleared reading stays cleared.
            if (this._destroyed || !this._config.context.enabled)
                return;
            this._sessions.set(id, scan);
            this._view?.onVendorChanged?.(id);
        } catch (e) {
            if (!this._isCancelled(e))
                console.warn(`ai-usagebar: context scan failed: ${e}`);
        }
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
        this._devFetch.destroy();
        this._poller.destroy();
        this._trends.destroy();
        this._sessions.clear();
        this._activity.clear();
        this._activityReads.clear();
        this._incidents.clear();
        this._caches.clear();
        this._secretStore?.destroy();
        this._secrets.clear();
        this._locked.clear();
        this._unsettled.clear();
        this._settings = null;
        this._notifier = null;
    }
}
