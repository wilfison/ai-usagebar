// What the extension knows and does between two enables, and all the view
// (ui/indicator.js) talks to. It wires the parts imported below and applies a
// settings change to them. Built once in enable(): a panel move rebuilds only
// the view, which repaints from here at once. Pure: the shell is injected.
import {LiveConfig} from './live-config.js';
import {warnOnFailure} from './log.js';
import {PollLoop} from './poll-loop.js';
import {SecretReader} from './secret-reader.js';
import {settingsEffects} from './settings-effect.js';
import {SettingsWatch} from './settings-watch.js';
import {VendorSelection} from './vendor-selection.js';
import {VendorStore} from './vendor-store.js';

export class Controller {
    // `timers` is `{seconds(secs, fn), idle(fn), remove(id)}`, `fn` answering
    // whether to run again; `signal` the Cancellable of every request and scan;
    // `secretStore` the keyring; `beforeFirstPoll(settings)` runs on settings
    // that see its secrets; `vendorDeps` is the rest of what VendorStore takes.
    constructor({settings, timers, getenv, signal, secretStore = null, beforeFirstPoll = () => {}, ...vendorDeps}) {
        this._signal = signal;
        this._beforeFirstPoll = beforeFirstPoll;
        this._destroyed = false;
        this._view = null;

        this._secrets = new SecretReader({settings, getenv, store: secretStore, onRead: () => this._live.update()});
        this._live = new LiveConfig(() => this._secrets.view());
        this._selection = new VendorSelection({settings, readConfig: () => this._live.read()});
        this._selection.sync(this.config);

        this._vendors = new VendorStore({
            ...vendorDeps, getenv, signal,
            getConfig: () => this.config,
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
            getIntervalSecs: () => this.config.refreshIntervalSecs,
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
        return this._live.current;
    }

    get theme() {
        return this._live.theme;
    }

    get activeId() {
        return this._selection.activeId;
    }

    get pollIds() {
        return this._selection.pollIds;
    }

    // One view at a time; with none, a result only updates the state.
    attach(view) {
        this._view = view;
    }

    detach(view) {
        if (this._view === view)
            this._view = null;
    }

    // The keyring first: a card never shows "no API key" for a key in there.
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
        await Promise.all(this._live.enabledIds().map(id => this.refresh(id, {all: true})));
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
        return this._vendors.cardView(id, this.theme);
    }

    rescanActivity() {
        return this._vendors.rescanActivity(this._live.enabledIds());
    }

    _applySettings(keys) {
        const effects = settingsEffects(keys);
        this._live.update();
        if (effects.interval)
            this._poll.rearm();
        if (effects.updateCheck)
            this._view?.onUpdateDue?.();
        if (!effects.sync)
            return;

        // Fetched now: a vendor that joined the poll set (the 60 s cache TTL
        // spares the network on a quick return) and a polled one whose card
        // a changed key left outdated.
        const sync = this._selection.sync(this.config);
        this._vendors.seed(sync.added);
        this._view?.onSync?.(sync);
        for (const id of new Set([...sync.added, ...this._vendors.outdatedBy(keys, this.pollIds)]))
            this.refresh(id).catch(warnOnFailure('refresh'));
        this._vendors.applyOptions(this._live.enabledIds());
        this._view?.onRepaint?.();
    }

    async _fetch(ids) {
        await this._secrets.settle();
        await Promise.all(ids.map(id => this.refresh(id)));
    }

    // Repaints only: the new key is used from the next poll.
    _reloadSecrets() {
        this._secrets.reload().then(read => {
            if (read)
                this._view?.onRepaint?.();
        }).catch(warnOnFailure('keyring read'));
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
