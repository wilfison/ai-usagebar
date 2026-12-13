// What the extension knows and does between two enables: the config, the
// active vendor, the poll set and the poll timer. What is known of each vendor
// is in lib/vendor-store.js, the settings' signal in lib/settings-watch.js and
// the keyring's secrets in lib/secret-reader.js. Built once in enable(), so a
// panel move rebuilds only the view (ui/indicator.js), which repaints from
// here at once. Pure: the settings object, the timers, the keyring and all
// that VendorStore takes are injected.
import {readConfig} from './config.js';
import {
    normalizeActive, cycleVendor, enabledVendors, isPinnedMode, pollVendors,
} from './config-resolve.js';
import {warnOnFailure} from './log.js';
import {SecretReader} from './secret-reader.js';
import {settingsEffects} from './settings-effect.js';
import {SettingsWatch} from './settings-watch.js';
import {defaultTheme, withOverrides} from './theme.js';
import {VendorStore} from './vendor-store.js';
import {refetchVendors} from './vendors.js';

export class Controller {
    // `timers` is `{seconds(secs, fn), idle(fn), remove(id)}`, with `fn`
    // answering whether to run again; `signal` the Cancellable of every
    // request and scan; `secretStore` the keyring (lib/secret-store.js);
    // `beforeFirstPoll(settings)` runs once the secrets are read, on settings
    // that see them. `vendorDeps` goes to VendorStore as is, among it
    // `devFetch`, the dev overrides (ui/devFetch.js).
    constructor({settings, timers, getenv, signal, secretStore = null, beforeFirstPoll = () => {}, ...vendorDeps}) {
        this._settings = settings;
        this._timers = timers;
        this._signal = signal;
        this._beforeFirstPoll = beforeFirstPoll;
        this._started = false;
        this._secretsMoved = false;     // since start() last read them
        this._destroyed = false;
        this._view = null;
        this._pollTimerId = null;

        this._secrets = new SecretReader({settings, getenv, store: secretStore, onRead: () => this._readConfig()});
        this._readConfig();
        this._activeId = normalizeActive(this._config);
        this._pollIds = pollVendors(this._config);
        this._rebuildTheme();

        this._vendors = new VendorStore({
            ...vendorDeps, getenv, signal,
            getConfig: () => this._config,
            isPolled: id => this._pollIds.includes(id),
            isLocked: id => this._secrets.isLockedFor(id),
            onBusy: (id, busy) => this._view?.onBusy?.(id, busy),
            onChange: id => this._view?.onVendorChanged?.(id),
        });
        this._vendors.seed(this._pollIds);

        this._watch = new SettingsWatch({
            settings, timers,
            onSecrets: () => this._reloadSecrets(),
            onPrimary: () => this._selectPrimary(),
            onKeys: keys => this._applySettings(keys),
        });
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
        return migrated.then(() => this._firstSecrets()).catch(warnOnFailure('keyring read')).then(() => {
            if (this._destroyed)
                return;
            this._started = true;
            this._beforeFirstPoll(this._secrets.view());
            this._refresh().catch(warnOnFailure('refresh'));
            this._rearmPollTimer();
        });
    }

    // Until no secret changed meanwhile: the first poll uses the newest.
    async _firstSecrets() {
        do {
            this._secretsMoved = false;
            await this._secrets.load();
        } while (this._secretsMoved);
    }

    // Back from a suspend or an offline spell (lib/wake-watch.js): the late
    // vendors are fetched now, and the poll timer keeps its own beat.
    wake() {
        if (!this._started || this._destroyed)
            return;
        this._refresh(this._vendors.late(this._pollIds)).catch(warnOnFailure('refresh'));
    }

    refresh(id, opts) {
        return this._vendors.refresh(id, opts);
    }

    async refreshAll() {
        await Promise.all(this.enabledIds().map(id => this.refresh(id, {all: true})));
    }

    // The settings change comes back through _applySettings().
    setActiveVendor(id) {
        this._settings.set_string('active-vendor', id);
    }

    // A scroll by `delta` (+1 up, -1 down): the vendor it selects, already
    // written, or null when it selects none (pinned, fewer than two vendors).
    cycleActive(delta) {
        // Read fresh: the last scroll's active-vendor write is applied from an
        // idle, so this._config may still name the vendor before it.
        const config = readConfig(this._secrets.view());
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

    shownResult(id) {
        return this._vendors.shownResult(id);
    }

    latestFetch(ids) {
        return this._vendors.latestFetch(ids);
    }

    cardView(id) {
        return this._vendors.cardView(id, this._theme);
    }

    rescanActivity() {
        return this._vendors.rescanActivity(this.enabledIds());
    }

    _stopPollTimer() {
        if (this._pollTimerId !== null)
            this._timers.remove(this._pollTimerId);
        this._pollTimerId = null;
    }

    _rearmPollTimer() {
        this._stopPollTimer();
        this._pollTimerId = this._timers.seconds(this._config.refreshIntervalSecs, () => {
            this._refresh().catch(warnOnFailure('refresh'));
            this._view?.onUpdateDue?.();
            return true;
        });
    }

    // A primary-vendor change forces active := primary. The write re-enters
    // the watch as 'active-vendor', so there is no recursion.
    _selectPrimary() {
        const primary = this._settings.get_string('primary-vendor');
        if (this._settings.get_string('active-vendor') !== primary)
            this.setActiveVendor(primary);
    }

    _applySettings(keys) {
        const effects = settingsEffects(keys);
        this._readConfig();
        if (effects.interval)
            this._rearmPollTimer();
        if (effects.updateCheck)
            this._view?.onUpdateDue?.();
        if (!effects.sync)
            return;

        // A vendor that joined the poll set (scroll write, primary sync, a pin, or a
        // disable that bumped the fallback) is fetched now; a cache-warm revisit
        // skips the network via the 60s TTL.
        // So is a polled vendor whose reading a changed key made wrong
        // (`refetchOn`): its own fetch tells the cached one apart.
        const added = this._syncTargets();
        const changed = refetchVendors(keys).filter(id => this._pollIds.includes(id));
        for (const id of new Set([...added, ...changed]))
            this.refresh(id).catch(warnOnFailure('refresh'));
        if (effects.rebuildTheme)
            this._rebuildTheme();
        this._vendors.applyOptions(this.enabledIds());
        this._view?.onRepaint?.();
    }

    // Re-resolve the active vendor and the poll set from the config, and have
    // the view follow; returns the ids that joined the poll set.
    _syncTargets() {
        const activeId = normalizeActive(this._config);
        const activeChanged = activeId !== this._activeId;
        this._activeId = activeId;
        const before = this._pollIds;
        this._pollIds = pollVendors(this._config);

        const added = this._pollIds.filter(id => !before.includes(id));
        this._vendors.seed(added);
        this._view?.onSync?.({added, activeChanged});
        return added;
    }

    // The config is kept current by the `changed` signal (_applySettings), so
    // a tick does not read it again.
    async _refresh(ids = this._pollIds) {
        // A locked keyring may have been unlocked since.
        if (this._secrets.isUnsettled)
            await this._secrets.load();
        await Promise.all(ids.map(id => this.refresh(id)));
    }

    _readConfig() {
        this._config = readConfig(this._secrets.view());
    }

    // The preferences changed a secret: read them again and repaint. The new
    // key is used from the next poll, as a changed inline key always was.
    // Before the first poll start() reads them itself, again if need be.
    _reloadSecrets() {
        this._secretsMoved = true;
        if (this._started)
            this._secrets.load().then(() => this._view?.onRepaint?.()).catch(warnOnFailure('keyring read'));
    }

    _rebuildTheme() {
        this._theme = withOverrides(defaultTheme(), this._config.colors);
    }

    // Releases every source, handler and request it started.
    destroy() {
        this._destroyed = true;
        this._view = null;
        this._stopPollTimer();
        this._watch.destroy();
        this._signal.cancel();
        this._vendors.destroy();
        this._secrets.destroy();
        this._settings = null;
    }
}
