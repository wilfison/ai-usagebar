import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {readConfig} from './lib/config.js';
import {disposeSession, setUserAgent} from './lib/http.js';
import {autoEnable} from './ui/autoEnable.js';
import {Indicator} from './ui/indicator.js';
import {Notifier} from './ui/notifier.js';

const TOGGLE_MENU_KEY = 'toggle-menu';
const DETECT_TIMEOUT_SECS = 3;

export default class AiUsagebarExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        setUserAgent(`ai-usagebar/${this.metadata['version-name']}`);
        this._notifier = new Notifier(this.path);
        this._placeId = null;
        this._settings.connectObject(
            'changed::panel-box', () => this._queuePlace(),
            'changed::panel-index', () => this._queuePlace(),
            this);
        // The first poll waits for detection, so a vendor it turns on is
        // fetched once, not again on the settings change. A stalled probe
        // (a hung network home) must not hide the indicator: after a few
        // seconds it is built anyway and a late enable arrives as a change.
        const session = this._session = {placed: false, timeoutId: 0};
        const placeOnce = () => {
            if (this._session !== session || session.placed)
                return;
            session.placed = true;
            if (session.timeoutId) {
                GLib.Source.remove(session.timeoutId);
                session.timeoutId = 0;
            }
            try {
                this._place();
            } catch (e) {
                console.error(`ai-usagebar: indicator build failed: ${e}`);
            }
        };
        session.timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, DETECT_TIMEOUT_SECS, () => {
            session.timeoutId = 0;
            placeOnce();
            return GLib.SOURCE_REMOVE;
        });
        autoEnable(this._settings).then(placeOnce);

        // Bound here, not on the indicator, so it survives _place() rebuilds.
        Main.wm.addKeybinding(TOGGLE_MENU_KEY, this._settings, Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._indicator?.menu.toggle());
    }

    // Both keys can change in one turn (a reset): one rebuild for the pair.
    _queuePlace() {
        this._placeId ??= GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._placeId = null;
            this._place();
            return GLib.SOURCE_REMOVE;
        });
    }

    // A panel item cannot change area in place, so a new position rebuilds it;
    // the cache's fresh TTL keeps that from refetching.
    _place() {
        this._indicator?.destroy();
        this._indicator = new Indicator(this._settings, () => this.openPreferences(), this.path,
            this.metadata['version-name'], this._notifier);
        const {box, index} = readConfig(this._settings).panel;
        Main.panel.addToStatusArea(this.uuid, this._indicator, index, box);
    }

    disable() {
        if (this._session?.timeoutId)
            GLib.Source.remove(this._session.timeoutId);
        this._session = null;
        Main.wm.removeKeybinding(TOGGLE_MENU_KEY);
        this._settings.disconnectObject(this);
        if (this._placeId) {
            GLib.Source.remove(this._placeId);
            this._placeId = null;
        }
        this._indicator?.destroy();
        this._indicator = null;
        this._notifier.destroy();
        this._notifier = null;
        disposeSession();
        this._settings = null;
    }
}
