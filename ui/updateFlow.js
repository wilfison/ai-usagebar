import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {RELEASES_PAGE_URL} from '../lib/update-check.js';
import {failedNotification, installedNotification} from '../lib/update-install.js';

export function openReleasesPage() {
    try {
        Gio.AppInfo.launch_default_for_uri(RELEASES_PAGE_URL, global.create_app_launch_context(0, -1));
    } catch (e) {
        console.warn(`ai-usagebar: could not open the releases page: ${e}`);
    }
}

// What happens after a click on Update or What's new. Owned by the extension,
// not the indicator: a delivered notification outlives the popup item.
export class UpdateFlow {
    constructor({updater, notifier, version}) {
        this._updater = updater;
        this._notifier = notifier;
        this._version = version;
        this._destroyed = false;
    }

    // The shell leaves the message list and the overview open on a click.
    showReleases() {
        Main.overview.hide();
        Main.panel.closeCalendar();
        openReleasesPage();
    }

    // The buttons of the offer notification, for its translated labels.
    offerActions([updateLabel, whatsNewLabel]) {
        return [
            {label: updateLabel, onActivate: () => this.install()},
            {label: whatsNewLabel, onActivate: () => this.showReleases()},
        ];
    }

    // Installs and tells how it went; nothing is told once disabled, nor for a
    // download that disable() cancelled.
    async install() {
        const result = await this._updater.install(this._version);
        if (this._destroyed || result.reason === 'cancelled')
            return result;
        const done = result.ok ? installedNotification(result.version, _) : failedNotification(_);
        await this._notifier.deliver([done], {
            save: () => Promise.resolve(),
            sound: 'AI Usage Bar',
            onActivate: result.ok ? null : () => this.showReleases(),
            once: result.ok ? `updated:${result.version}` : null,
        }).catch(e => console.warn(`ai-usagebar: update notification failed: ${e}`));
        return result;
    }

    destroy() {
        this._destroyed = true;
    }
}
