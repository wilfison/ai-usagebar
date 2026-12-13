// What the extension knows and does between two enables. The controller holds
// the live config and the theme, applies a settings change to the parts below
// and is all the view (ui/indicator.js) talks to:
// - lib/vendor-store.js: what is known of each vendor;
// - lib/vendor-selection.js: the active vendor and the poll set;
// - lib/poll-loop.js: when the poll set is fetched;
// - lib/settings-watch.js: the settings' signal;
// - lib/secret-reader.js: the keyring's secrets.
// Built once in enable(), so a panel move rebuilds only the view, which
// repaints from here at once. Pure: the settings object, the timers, the
// keyring and all that VendorStore takes are injected.
import {readConfig} from './config.js';
import {enabledVendors} from './config-resolve.js';
import {warnOnFailure} from './log.js';
import {PollLoop} from './poll-loop.js';
import {SecretReader} from './secret-reader.js';
import {settingsEffects} from './settings-effect.js';
import {SettingsWatch} from './settings-watch.js';
import {defaultTheme, withOverrides} from './theme.js';
import {VendorSelection} from './vendor-selection.js';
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
        this._signal = signal;
        this._beforeFirstPoll = beforeFirstPoll;
        this._destroyed = false;
        this._view = null;

        this._secrets = new SecretReader({settings, getenv, store: secretStore, onRead: () => this._updateConfig()});
        this._updateConfig();
        this._selection = new VendorSelection({settings, readConfig: () => this._readConfig()});
        this._selection.sync(this._config);
        this._rebuildTheme();

        this._vendors = new VendorStore({
            ...vendorDeps, getenv, signal,
            getConfig: () => this._config,
            isPolled: id => this._selection.isPolled(id),
            isLocked: id => this._secrets.isLockedFor(id),
            onBusy: (id, busy) => this._view?.onBusy?.(id, busy),
            onChange: id => this._view?.onVendorChanged?.(id),
        });
        this._vendors.seed(this.pollIds);

        this._poll = new PollLoop({
            timers,
            fetch: ids => this._fetch(ids),
            getIds: () => this.pollIds,
            getLateIds: () => this._vendors.late(this.pollIds),
            getIntervalSecs: () => this._config.refreshIntervalSecs,
            onTick: () => this._view?.onUpdateDue?.(),
        });
        this._watch = new SettingsWatch({
            settings, timers,
            onSecrets: () => this._reloadSecrets(),
            onPrimary: () => this._selection.selectPrimary(),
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
        return this._selection.activeId;
    }

    get pollIds() {
        return this._selection.pollIds;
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

    // Reads the keyring, then the first poll and the poll timer: a card never
    // shows "no API key" for a key the keyring was about to give.
    async start() {
        await this._secrets.loadFirst();
        if (this._destroyed)
            return;
        this._beforeFirstPoll(this._secrets.view());
        this._poll.start();
    }

    wake() {
        this._poll.wake();
    }

    refresh(id, opts) {
        return this._vendors.refresh(id, opts);
    }

    async refreshAll() {
        await Promise.all(this.enabledIds().map(id => this.refresh(id, {all: true})));
    }

    cycleActive(delta) {
        return this._selection.cycle(delta);
    }

    focusVendor(id) {
        this._selection.focus(id);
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

    _applySettings(keys) {
        const effects = settingsEffects(keys);
        this._updateConfig();
        if (effects.interval)
            this._poll.rearm();
        if (effects.updateCheck)
            this._view?.onUpdateDue?.();
        if (!effects.sync)
            return;

        // A vendor that joined the poll set (scroll write, primary sync, a pin, or a
        // disable that bumped the fallback) is fetched now; a cache-warm revisit
        // skips the network via the 60s TTL.
        // So is a polled vendor whose reading a changed key made wrong
        // (`refetchOn`): its own fetch tells the cached one apart.
        const sync = this._selection.sync(this._config);
        this._vendors.seed(sync.added);
        this._view?.onSync?.(sync);
        const changed = refetchVendors(keys).filter(id => this._selection.isPolled(id));
        for (const id of new Set([...sync.added, ...changed]))
            this.refresh(id).catch(warnOnFailure('refresh'));
        if (effects.rebuildTheme)
            this._rebuildTheme();
        this._vendors.applyOptions(this.enabledIds());
        this._view?.onRepaint?.();
    }

    // The config is kept current by the `changed` signal (_applySettings), so
    // a tick does not read it again.
    async _fetch(ids) {
        await this._secrets.settle();
        await Promise.all(ids.map(id => this.refresh(id)));
    }

    _readConfig() {
        return readConfig(this._secrets.view());
    }

    _updateConfig() {
        this._config = this._readConfig();
    }

    // The preferences changed a secret: repaint. The new key is used from the
    // next poll, as a changed inline key always was.
    _reloadSecrets() {
        this._secrets.reload().then(read => {
            if (read)
                this._view?.onRepaint?.();
        }).catch(warnOnFailure('keyring read'));
    }

    _rebuildTheme() {
        this._theme = withOverrides(defaultTheme(), this._config.colors);
    }

    // Releases every source, handler and request it started.
    destroy() {
        this._destroyed = true;
        this._view = null;
        this._poll.destroy();
        this._watch.destroy();
        this._signal.cancel();
        this._vendors.destroy();
        this._selection.destroy();
        this._secrets.destroy();
    }
}
