import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension, gettext as _, ngettext} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Cache, removeLegacyMirror} from './lib/cache.js';
import {isCancelled} from './lib/gio-file.js';
import {readConfig} from './lib/config.js';
import {scanActivity} from './lib/context/activity-scan.js';
import {scanSessions} from './lib/context/scan.js';
import {Controller} from './lib/controller.js';
import {setNumberLocale} from './lib/format.js';
import {disposeSession, request, setUserAgent} from './lib/http.js';
import {SecretStore} from './lib/secret-store.js';
import {systemLocale} from './lib/system-locale.js';
import {Updater} from './lib/update-installer.js';
import {WakeWatch} from './lib/wake-watch.js';
import {autoEnable} from './ui/autoEnable.js';
import {DesktopWidget} from './ui/desktopWidget.js';
import {DevFetch} from './ui/devFetch.js';
import {Indicator} from './ui/indicator.js';
import {Notifier} from './ui/notifier.js';
import {UpdateFlow} from './ui/updateFlow.js';

const TOGGLE_MENU_KEY = 'toggle-menu';

// The Controller's timers, on the default main loop; `fn` answers whether to run again.
const sourceOf = fn => () => (fn() ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE);
const TIMERS = Object.freeze({
    seconds: (secs, fn) => GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, secs, sourceOf(fn)),
    millis: (ms, fn) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, sourceOf(fn)),
    idle: fn => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, sourceOf(fn)),
    remove: id => GLib.Source.remove(id),
});

// Null where there is none (a container): only the network is watched then.
function systemBus() {
    try {
        return Gio.DBus.system;
    } catch {
        return null;
    }
}

export default class AiUsagebarExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        setUserAgent(`ai-usagebar/${this.metadata['version-name']}`);
        this._notifier = new Notifier(this.path, id => this._indicator?.openOn(id));
        // Its own cancellable: the indicator's dies on every panel move.
        this._updateCancellable = new Gio.Cancellable();
        this._devFetch = new DevFetch();
        this._updater = new Updater({
            extensionDir: this.path,
            cancellable: this._updateCancellable,
            shellMajor: Config.PACKAGE_VERSION.split('.')[0],
            devFetch: this._devFetch,
        });
        this._updater.removeStale();
        this._updateFlow = new UpdateFlow({updater: this._updater, notifier: this._notifier,
            version: this.metadata['version-name']});
        this._placeId = null;
        this._watchClockFormat();
        this._settings.connectObject(
            'changed::panel-box', () => this._queuePlace(),
            'changed::panel-index', () => this._queuePlace(),
            this);
        const signal = new Gio.Cancellable();
        // Outlives every _place() rebuild: the view repaints from it at once.
        this._controller = new Controller({
            settings: this._settings,
            timers: TIMERS,
            http: request,
            getenv: name => GLib.getenv(name),
            signal,
            devFetch: this._devFetch,
            makeCache: id => new Cache(id),
            scanSessions,
            scanActivity,
            isCancelled,
            notifier: this._notifier,
            secretStore: new SecretStore(),
            // Once the keyring is read, so a key kept there counts as a
            // credential; a vendor it turns on joins the poll set at once.
            beforeFirstPoll: settings => autoEnable(settings, signal),
            _,
            ngettext,
        });
        this._place();
        this._watchWidget();
        this._controller.start();
        removeLegacyMirror();
        this._watchWake();

        // Bound here, not on the indicator, so it survives _place() rebuilds.
        Main.wm.addKeybinding(TOGGLE_MENU_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._indicator?.menu.toggle());
    }

    // Clocks follow the shell's; dates, numbers and money the user's formats.
    _watchClockFormat() {
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const getenv = name => GLib.getenv(name);
        const apply = () => setNumberLocale({
            locale: systemLocale('LC_NUMERIC', getenv),
            dateLocale: systemLocale('LC_TIME', getenv),
            hour12: this._interface.get_string('clock-format') === '12h',
        });
        this._interface.connectObject('changed::clock-format', () => {
            apply();
            this._controller.repaint();
        }, this);
        apply();
    }

    _watchWake() {
        this._wakeWatch = new WakeWatch({
            monitor: Gio.NetworkMonitor.get_default(),
            bus: systemBus(),
            timers: TIMERS,
            onWake: () => this._controller?.wake(),
        });
    }

    // Both keys can change in one turn (a reset): one rebuild for the pair.
    _queuePlace() {
        this._placeId ??= GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._placeId = null;
            this._place();
            return GLib.SOURCE_REMOVE;
        });
    }

    // A panel item cannot change area in place, so a new position rebuilds
    // it; only the view goes, the controller and its results stay. The
    // position is read fresh: the controller applies the same change from an
    // idle of its own, which may not have run yet.
    _place() {
        const {box, index} = readConfig(this._settings).panel;
        this._indicator?.destroy();
        this._indicator = new Indicator(this._controller, box, () => this._leaveToPreferences(), this.path,
            this.metadata['version-name'], {notifier: this._notifier, updater: this._updater, devFetch: this._devFetch, flow: this._updateFlow});
        Main.panel.addToStatusArea(this.uuid, this._indicator, index, box);
    }

    // The desktop widget follows the controller's config, not the setting: when
    // onRepaint comes, the vendors that joined the poll set for it are seeded,
    // so its first paint has something to show.
    _watchWidget() {
        this._widget = null;
        const sync = () => {
            const {enabled} = this._controller.config.desktopWidget;
            if (enabled === (this._widget !== null))
                return;
            this._widget?.destroy();
            this._widget = enabled ? new DesktopWidget(this._controller, () => this.openPreferences(), this.path) : null;
        };
        this._controller.attach({onRepaint: sync});
        sync();
    }

    // The popup's buttons are plain ones, which do not close it as a menu item does.
    _leaveToPreferences() {
        this._indicator.menu.itemActivated();
        this.openPreferences();
    }

    disable() {
        Main.wm.removeKeybinding(TOGGLE_MENU_KEY);
        this._settings.disconnectObject(this);
        this._interface.disconnectObject(this);
        this._interface = null;
        setNumberLocale();
        if (this._placeId) {
            GLib.Source.remove(this._placeId);
            this._placeId = null;
        }
        this._wakeWatch.destroy();
        this._wakeWatch = null;
        this._indicator.destroy();
        this._indicator = null;
        this._widget?.destroy();
        this._widget = null;
        this._controller.destroy();
        this._controller = null;
        this._updateFlow.destroy();
        this._updateFlow = null;
        this._notifier.destroy();
        this._notifier = null;
        // Ends a download; a gnome-extensions install already running finishes.
        this._updateCancellable.cancel();
        this._updateCancellable = null;
        this._updater = null;
        this._devFetch = null;
        disposeSession();
        this._settings = null;
    }
}
