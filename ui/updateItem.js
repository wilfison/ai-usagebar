import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {request} from '../lib/http.js';
import {isSuccess, bodyText} from '../lib/http-util.js';
import {
    RELEASES_API_URL, afterCheck, isDue, markNotified, parseLatestTag, parseState, updateNotification, updateToNotify,
} from '../lib/update-check.js';
import {updateItemLabel, updateOfferNotification, updateView} from '../lib/update-install.js';
import {readUpdateState, writeUpdateState} from '../lib/update-store.js';
import {openReleasesPage} from './updateFlow.js';

// The popup's update items, hidden until GitHub names a newer release: one
// that installs it (or only links it, or reminds to log out) and What's new.
// Also the notification that tells of it once per version.
export class UpdateItem {
    // `updates` is `{notifier, updater, devFetch, flow}`, all owned by the extension.
    constructor(version, cancellable, {notifier, updater, devFetch, flow}) {
        this._version = version;
        this._notifier = notifier;
        this._updater = updater;
        this._flow = flow;
        // AI_USAGEBAR_FAKE_UPDATE: answered without a request, the real state left alone.
        this._fake = devFetch?.fakeUpdate ?? null;
        this._cancellable = cancellable;
        this._busy = false;
        this._destroyed = false;
        this._enabled = false;
        this._state = null;     // read from disk once, then kept here
        this._kind = 'none';
        this.item = new PopupMenu.PopupImageMenuItem('', 'software-update-available-symbolic');
        this.item.connect('activate', () => this._onActivate());
        this.whatsNewItem = new PopupMenu.PopupImageMenuItem(_("What's new"), 'web-browser-symbolic');
        this.whatsNewItem.connect('activate', openReleasesPage);
        this._hide();
    }

    // Rides the poll tick: the on-disk deadline, not a timer, keeps it to one
    // request a day across indicator rebuilds and logins. The disk is read on
    // the first tick only.
    async check({enabled, install}) {
        this._enabled = enabled;
        this._install = install;
        if (!enabled) {
            this._hide();
            return;
        }
        // Turned back on while a check is in flight: show what is known already.
        if (this._state)
            this.refresh().catch(e => console.warn(`ai-usagebar: update item: ${e}`));
        if (this._busy)
            return;
        this._busy = true;
        try {
            this._state ??= this._fake ? parseState('') : await readUpdateState();
            if (this._destroyed)
                return;
            if (isDue(this._state, Date.now()))
                await this._checkNow();
            await this.refresh();
            await this._notify();
        } catch (e) {
            console.warn(`ai-usagebar: update check failed: ${e}`);
        } finally {
            this._busy = false;
        }
    }

    async _checkNow() {
        const latest = this._fake ? this._fake.version : await this._fetchLatest();
        if (this._destroyed)
            return;
        this._state = afterCheck(this._state, latest, Date.now());
        if (this._fake)
            return;
        try {
            await writeUpdateState(this._state);
        } catch (e) {
            console.debug(`ai-usagebar: update state write failed: ${e}`);
        }
    }

    // What the popup and the notification offer, once the Updater knows
    // whether this copy can install itself.
    async _view() {
        await this._updater.ready();
        return updateView({
            state: this._state,
            running: this._version,
            disk: await this._updater.diskVersion(),
            installable: this._install && this._updater.canInstall(),
        });
    }

    // The check may have been turned off while the request was in flight. A
    // version already installed and waiting for a log-out is not announced.
    async _notify() {
        const version = this._enabled ? updateToNotify(this._state, this._version) : null;
        if (version === null)
            return;
        const view = await this._view();
        if (this._destroyed || (view.kind !== 'offer' && view.kind !== 'link'))
            return;
        const state = markNotified(this._state, version);
        const {actions: labels, ...offer} = updateOfferNotification(view.version, _);
        await this._notifier.deliver([view.kind === 'offer' ? offer : updateNotification(version, _)], {
            save: () => (this._fake ? Promise.resolve() : writeUpdateState(state)),
            sound: 'AI Usage Bar',
            onActivate: () => this._flow.showReleases(),
            actions: view.kind === 'offer' ? this._flow.offerActions(labels) : [],
            once: `update:${version}`,
        });
        this._state = state;
    }

    // The newest release tag, or null when GitHub did not answer with one.
    async _fetchLatest() {
        const res = await request({
            url: RELEASES_API_URL,
            headers: {Accept: 'application/vnd.github+json'},
            cancellable: this._cancellable,
        });
        return isSuccess(res.status) ? parseLatestTag(bodyText(res)) : null;
    }

    // Rereads the version on disk and repaints: on every check, when the
    // popup opens and when an install started here ends. Nothing is
    // subscribed to: an install started from the notification shows on the
    // next opening.
    async refresh() {
        if (!this._enabled || this._state === null)
            return;
        const view = await this._view();
        if (this._destroyed || !this._enabled)
            return;
        this._kind = view.kind;
        const label = updateItemLabel(view, this._updater.installing, _);
        this.item.visible = label !== null;
        this.whatsNewItem.visible = view.kind === 'offer' || view.kind === 'restart';
        if (label === null)
            return;
        this.item.label.text = label.text;
        this.item.setSensitive(label.sensitive);
    }

    _hide() {
        this.item.visible = false;
        this.whatsNewItem.visible = false;
    }

    _onActivate() {
        if (this._kind === 'link') {
            openReleasesPage();
            return;
        }
        if (this._kind !== 'offer' || this._updater.installing)
            return;
        const warn = e => console.warn(`ai-usagebar: update item: ${e}`);
        const done = this._flow.install();
        this.refresh().catch(warn);
        done.then(() => (this._destroyed ? null : this.refresh())).catch(warn);
    }

    destroy() {
        this._destroyed = true;
    }
}
