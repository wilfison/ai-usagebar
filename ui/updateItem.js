import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {request} from '../lib/http.js';
import {isSuccess, bodyText} from '../lib/http-util.js';
import {
    RELEASES_API_URL, afterCheck, availableUpdate, isDue, markNotified, parseLatestTag, parseState,
    updateNotification, updateTitle, updateToNotify,
} from '../lib/update-check.js';
import {updateOfferNotification, updateView} from '../lib/update-install.js';
import {readUpdateState, writeUpdateState} from '../lib/update-store.js';
import {openReleasesPage} from './updateFlow.js';

// The "Update available" menu item, hidden until GitHub names a newer release,
// and the notification that tells of it once per version.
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
        this.item = new PopupMenu.PopupImageMenuItem('', 'software-update-available-symbolic');
        this.item.visible = false;
        this.item.connect('activate', openReleasesPage);
    }

    // Rides the poll tick: the on-disk deadline, not a timer, keeps it to one
    // request a day across indicator rebuilds and logins. The disk is read on
    // the first tick only.
    async check({enabled, install}) {
        this._enabled = enabled;
        this._install = install;
        if (!enabled) {
            this.item.visible = false;
            return;
        }
        // Turned back on while a check is in flight: show what is known already.
        if (this._state)
            this._paint(this._state);
        if (this._busy)
            return;
        this._busy = true;
        try {
            this._state ??= this._fake ? parseState('') : await readUpdateState();
            if (this._destroyed)
                return;
            this._paint(this._state);
            if (isDue(this._state, Date.now())) {
                await this._checkNow();
                if (this._destroyed)
                    return;
                this._paint(this._state);
            }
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

    _paint(state) {
        const latest = this._enabled ? availableUpdate(state, this._version) : null;
        if (latest)
            this.item.label.text = updateTitle(latest, _);
        this.item.visible = latest !== null;
    }

    destroy() {
        this._destroyed = true;
    }
}
