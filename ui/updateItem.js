import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {request} from '../lib/http.js';
import {isSuccess, bodyText} from '../lib/http-util.js';
import {
    RELEASES_API_URL, RELEASES_PAGE_URL, afterCheck, availableUpdate, isDue, markNotified, parseLatestTag, parseState,
    updateNotification, updateTitle, updateToNotify,
} from '../lib/update-check.js';
import {readUpdateState, writeUpdateState} from '../lib/update-store.js';

// Not a method: a delivered notification outlives the item.
function openReleasesPage() {
    try {
        Gio.AppInfo.launch_default_for_uri(RELEASES_PAGE_URL, global.create_app_launch_context(0, -1));
    } catch (e) {
        console.warn(`ai-usagebar: could not open the releases page: ${e}`);
    }
}

// The shell leaves the message list and the overview open on a click.
function onNotificationClicked() {
    Main.overview.hide();
    Main.panel.closeCalendar();
    openReleasesPage();
}

// The "Update available" menu item, hidden until GitHub names a newer release,
// and the notification that tells of it once per version.
export class UpdateItem {
    // `updates` is `{notifier, updater, devFetch}`, all owned by the extension.
    constructor(version, cancellable, {notifier, updater, devFetch}) {
        this._version = version;
        this._notifier = notifier;
        this._updater = updater;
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

    // The check may have been turned off while the request was in flight.
    async _notify() {
        const version = this._enabled ? updateToNotify(this._state, this._version) : null;
        if (version === null)
            return;
        const state = markNotified(this._state, version);
        await this._notifier.deliver([updateNotification(version, _)], {
            save: () => (this._fake ? Promise.resolve() : writeUpdateState(state)),
            sound: 'AI Usage Bar',
            onActivate: onNotificationClicked,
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
