// What the extension knows and does between two enables, and all the view
// (ui/indicator.js) talks to. It wires the parts imported below and applies a
// settings change to them. Built once in enable(): a panel move rebuilds only
// the view, which repaints from here at once. Pure: the shell is injected.
import {Debounce} from './debounce.js';
import {LiveConfig} from './live-config.js';
import {warnOnFailure} from './log.js';
import {PollLoop} from './poll-loop.js';
import {SecretReader} from './secret-reader.js';
import {isSecretKey} from './secrets.js';
import {settingsEffects} from './settings-effect.js';
import {SettingsWatch} from './settings-watch.js';
import {VendorDetection} from './vendor-detection.js';
import {VendorSelection} from './vendor-selection.js';
import {VendorStore} from './vendor-store.js';

// How long a scroll must rest on a vendor before it is fetched.
export const SCROLL_SETTLE_MS = 400;

export class Controller {
    // `timers` is `{seconds(secs, fn), millis(ms, fn), idle(fn), remove(id)}`, `fn` answering
    // whether to run again; `signal` the Cancellable of every request and scan;
    // `secretStore` the keyring; `detectVendors` as VendorDetection takes it;
    // `vendorDeps` is the rest of what VendorStore takes.
    constructor({settings, timers, getenv, signal, secretStore = null, detectVendors = async () => {}, ...vendorDeps}) {
        this._signal = signal;
        this._destroyed = false;
        this._firstRead = null;     // the keyring read start() waits for
        this._views = new Set();
        this._scrolledTo = new Set();   // vendors a scroll brought in, not fetched yet
        this._scroll = new Debounce({timers, arm: fn => timers.millis(SCROLL_SETTLE_MS, fn), run: () => this._fetchScrolledTo()});

        this._secrets = new SecretReader({settings, getenv, store: secretStore, onRead: () => this._live.update()});
        this._detection = new VendorDetection({settings, secrets: this._secrets, detectVendors});
        this._live = new LiveConfig(() => this._secrets.view());
        this._selection = new VendorSelection({settings, readConfig: () => this._live.read()});
        this._selection.sync(this.config);

        this._vendors = new VendorStore({
            ...vendorDeps, getenv, signal,
            getConfig: () => this.config,
            isPolled: id => this._selection.isPolled(id),
            isLocked: id => this._secrets.isLockedFor(id),
            onBusy: (id, busy) => this._tell('onBusy', id, busy),
            onChange: id => this._tell('onVendorChanged', id),
        });
        this._vendors.seed(this.pollIds);

        this._poll = new PollLoop({
            timers,
            fetch: ids => this._fetch(ids),
            getIds: () => this.pollIds,
            getLateIds: () => this._vendors.late(this.pollIds),
            getIntervalSecs: () => this.config.refreshIntervalSecs,
            onTick: () => this._tell('onUpdateDue'),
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

    // With no view, a result only updates the state.
    attach(view) {
        this._views.add(view);
    }

    detach(view) {
        this._views.delete(view);
    }

    // Each view has only the methods it needs. A view may attach or detach
    // another from here: one that joined has read the state already, one that
    // left must not be called.
    _tell(method, ...args) {
        for (const view of [...this._views]) {
            if (this._views.has(view))
                view[method]?.(...args);
        }
    }

    // The same state, written another way (the clock format changed).
    repaint() {
        this._tell('onRepaint');
    }

    // The keyring first: a card never shows "no API key" for a key in there.
    async start() {
        this._firstRead = this._secrets.loadFirst();
        await this._firstRead;
        if (this._destroyed)
            return;
        await this._detection.run();
        if (this._destroyed)
            return;
        this._poll.start();
    }

    wake() {
        this._poll.wake();
    }

    refresh(id, opts) {
        return this._vendors.refresh(id, opts);
    }

    // Fetches a vendor never fetched, as its card is opened: "Loading…" alone is
    // no fetch, a scroll leaves it on the vendors it passes. Anything known of
    // it stays, an error too: the provider may have answered 429.
    ensureLoaded(id) {
        if (this._vendors.isAsked(id))
            return;
        this._vendors.seed([id]);
        this._tell('onVendorChanged', id);
        this._fetch([id]).catch(warnOnFailure('refresh'));
    }

    // Whether a fetch of `id` is in flight, for a view attached midway through it.
    isBusy(id) {
        return this._vendors.isBusy(id);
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

    cardView(id, opts) {
        return this._vendors.cardView(id, this.theme, opts);
    }

    rescanActivity() {
        return this._vendors.rescanActivity(this._live.enabledIds());
    }

    _applySettings(keys) {
        const effects = settingsEffects(keys);
        this._live.update();
        this._detection.onKeys(keys);
        if (effects.interval)
            this._poll.rearm();
        if (effects.updateCheck)
            this._tell('onUpdateDue');
        if (!effects.sync) {
            if (effects.repaint)
                this.repaint();
            return;
        }

        // Fetched now: a vendor that joined the poll set (the 60 s cache TTL
        // spares the network on a quick return) and one whose card a changed
        // key left outdated. A scroll changes `active-vendor` alone,
        // and may only be passing through.
        const sync = this._selection.sync(this.config);
        this._vendors.seed(sync.added);
        this._tell('onSync', sync);
        if (keys.every(key => key === 'active-vendor'))
            this._refreshOnceSettled(sync.added);
        else
            this._refreshEach(new Set([...sync.added, ...this._outdatedBy(keys)]));
        this._vendors.applyOptions(this._live.enabledIds());
        this.repaint();
    }

    // The enabled vendors whose card the changed `keys` left outdated. A secret
    // counts by its value (SecretReader.takeChanged()), not by its signal, and
    // once: the config is read again, as its own change may still be to apply.
    _outdatedBy(keys = []) {
        const changed = [...keys.filter(key => !isSecretKey(key)), ...this._secrets.takeChanged()];
        this._live.update();
        return this._vendors.outdatedBy(changed, this._live.enabledIds());
    }

    _refreshEach(ids) {
        for (const id of ids)
            this.refresh(id, {outdated: true}).catch(warnOnFailure('refresh'));
    }

    _refreshOnceSettled(ids) {
        for (const id of ids)
            this._scrolledTo.add(id);
        if (this._scrolledTo.size > 0)
            this._scroll.queue();
    }

    // Of the vendors the scroll went through, only the ones still polled.
    _fetchScrolledTo() {
        const polled = [...this._scrolledTo].filter(id => this._selection.isPolled(id));
        this._scrolledTo.clear();
        this._refreshEach(polled);
    }

    async _fetch(ids) {
        // A card may be opened before it ends.
        await this._firstRead;
        await this._secrets.settle();
        if (this._destroyed)
            return;
        // A keyring unlocked since also brings back a card nobody polls.
        const outdated = this._outdatedBy();
        await Promise.all([...new Set([...ids, ...outdated])].map(id => this.refresh(id, {outdated: outdated.includes(id)})));
    }

    // A vendor whose key was saved, replaced or deleted is fetched at once, so
    // its card answers whether the key works.
    _reloadSecrets() {
        this._secrets.reload().then(read => {
            if (!read || this._destroyed)
                return;
            this._refreshEach(this._outdatedBy());
            this.repaint();
        }).catch(warnOnFailure('keyring read'));
    }

    // Releases every source, handler and request it started.
    destroy() {
        this._destroyed = true;
        this._views.clear();
        this._scroll.cancel();
        this._poll.destroy();
        this._watch.destroy();
        this._signal.cancel();
        this._vendors.destroy();
        this._selection.destroy();
        this._detection.destroy();
        this._secrets.destroy();
    }
}
