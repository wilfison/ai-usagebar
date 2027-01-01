import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {isEnabled} from '../lib/config-resolve.js';
import {warnOnFailure} from '../lib/log.js';
import {shownMood} from '../lib/shown-mood.js';
import {footerRow} from '../lib/vendors/section-common.js';
import {VendorCards} from './vendorCards.js';
import {ActionBar} from './actionBar.js';
import {EmptyState} from './emptyState.js';
import {Tooltip} from './tooltip.js';
import {openUrl} from './openUrl.js';
import {PanelSegments} from './panelSegments.js';
import {ShellScheme} from './shellScheme.js';
import {UpdateItem} from './updateItem.js';
import {vendorMarks} from './vendorMark.js';

const RERENDER_INTERVAL_S = 60;

// The panel button and its popup: a view of the extension's Controller
// (lib/controller.js), which outlives it. A panel move destroys only this.
export const Indicator = GObject.registerClass(
class Indicator extends PanelMenu.Button {
    // `box` is the panel box it is placed in.
    // `updates` is `{notifier, updater, devFetch, flow}`, owned by the extension.
    _init(controller, box, openPreferences, extensionPath, version, updates) {
        const config = controller.config;
        // Centered like the clock's menu when beside it; _place() rebuilds on a box change.
        super._init(box === 'center' ? 0.5 : 0.0, 'ai-usagebar');

        // Pin the whole popup to a consistent width (see .aiusagebar-popup). Set
        // on the menu's item box so it holds regardless of which vendor sub-menu
        // is expanded, rather than on a per-section container nested in a submenu.
        this.menu.box.add_style_class_name('aiusagebar-popup');

        this._controller = controller;
        this._opening = false;  // while openOn() opens the popup
        this._cancellable = new Gio.Cancellable();

        const vendorMark = vendorMarks(controller, extensionPath);
        this._segments = new PanelSegments(this, controller, vendorMark, extensionPath);
        this.add_child(this._segments.actor);

        this._tooltip = new Tooltip();
        this._scheme = new ShellScheme(() => {
            this._scheme.applyTo(this.menu.box, 'aiusagebar-scheme');
            this._renderCards(this._cards.ids());
        });
        this._scheme.applyTo(this.menu.box, 'aiusagebar-scheme');

        this._openUrl = openUrl;
        // The cards go in above the separator on every (re)build.
        this._cards = new VendorCards(controller, this.menu, {
            tooltip: this._tooltip, scheme: this._scheme, vendorMark,
            openUrl: url => {
                this._openUrl(url);
                this.menu.close();
                // The browser window would open behind it.
                Main.overview.hide();
            },
            emptyState: new EmptyState(extensionPath, openPreferences),
        });
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._actions = new ActionBar(this._tooltip, extensionPath, {
            refresh: {iconName: 'view-refresh-symbolic', label: _('Refresh all'), onClick: () => controller.refreshAll().catch(warnOnFailure('refresh all'))},
            preferences: {iconName: 'preferences-system-symbolic', label: _('Preferences'), onClick: openPreferences},
        });
        this.menu.addMenuItem(this._actions.item);
        this._update = new UpdateItem(version, this._cancellable, updates);
        this.menu.addMenuItem(this._update.item);
        this.menu.addMenuItem(this._update.whatsNewItem);

        this._cards.rebuild(config);
        this._segments.rebuild(config);

        // The countdowns move between polls, which may be hours apart.
        this._renderTimeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, RERENDER_INTERVAL_S, () => {
            this.onRepaint();
            return GLib.SOURCE_CONTINUE;
        });

        this.menu.connectObject('open-state-changed', (_m, open) => {
            if (open)
                this._onPopupOpen();
            else
                this._onPopupClose();
        }, this);

        controller.attach(this);
        this.onUpdateDue();
    }

    // --- What the controller reports ---

    // Comes on every poll too. A closed popup catches up when it opens.
    onBusy() {
        if (this.menu.isOpen)
            this._updateStatus();
    }

    onVendorChanged(id) {
        this._segments.paint(id);
        this._renderCards([id]);
    }

    // The poll set or the active vendor moved: follow with the cards and
    // segments, and paint the vendors that joined.
    onSync({added, activeChanged}) {
        const config = this._controller.config;
        const rebuilt = this._cards.maybeRebuild(config);
        this._segments.maybeRebuild(config);
        this._renderCards(rebuilt ? this._cards.ids() : added);
        if (activeChanged)
            this._cards.expandOnly(this._controller.activeId);
    }

    // Repaint every panel segment and every card from the controller's state.
    onRepaint() {
        try {
            this._segments.paintAll();
            this._renderCards(this._cards.ids());
        } catch (e) {
            console.warn(`ai-usagebar: re-render failed: ${e}`);
        }
    }

    // Fire-and-forget on each poll tick: a rejection is only logged.
    onUpdateDue() {
        this._update.check(this._controller.config.updateCheck).catch(warnOnFailure('update check'));
    }

    // --- The view itself ---

    // The cards are only seen in the open popup, and opening it repaints them
    // all, so a closed one is left as it is.
    _renderCards(ids) {
        if (!this.menu.isOpen)
            return;
        for (const id of ids)
            this._cards.render(id);
        this._updateStatus();
    }

    // What is in flight, on the cards and the footer, which otherwise shows the
    // most recent successful fetch among the cards, beside the mascot in the
    // mood of the one nearest to its limit.
    _updateStatus() {
        const ids = this._cards.ids();
        this._cards.syncBusy();
        const busy = ids.some(id => this._controller.isBusy(id));
        const latest = this._controller.latestFetch(ids);
        const updated = latest ? footerRow({fetchedAt: latest}, _).text : '';
        this._actions.setBusy(busy);
        this._actions.setStatus(busy ? _('Refreshing…') : updated, shownMood(this._controller, ids));
    }

    vfunc_scroll_event(event) {
        const dir = event.get_scroll_direction();
        let delta;
        if (dir === Clutter.ScrollDirection.UP)
            delta = +1;
        else if (dir === Clutter.ScrollDirection.DOWN)
            delta = -1;
        else
            return Clutter.EVENT_PROPAGATE;  // SMOOTH / horizontal: ignore.

        const next = this._controller.cycleActive(delta);
        if (next === null)
            return Clutter.EVENT_PROPAGATE;
        // Expand synchronously for instant feedback; the settings handler (fired by
        // the active-vendor write) re-resolves and fetches the new vendor.
        this._cards.expandOnly(next);
        return Clutter.EVENT_STOP;
    }

    // A click or tap on the button focuses the nearest segment's vendor. The
    // click itself is the shell's (vfunc_event up to 49, a ClickGesture from 50),
    // so the event that opened the menu is read here; a keyboard open (Super+U,
    // Enter on the focused button) has no position and keeps the active vendor.
    _focusClickedSegment() {
        const event = Clutter.get_current_event();
        const type = event?.type();
        if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.BUTTON_RELEASE &&
            type !== Clutter.EventType.TOUCH_BEGIN && type !== Clutter.EventType.TOUCH_END)
            return;
        const [x] = event.get_coords();
        this._controller.focusVendor(this._segments.nearest(x));
    }

    // Opens the popup on a vendor, for a click elsewhere (a notification). One
    // no longer enabled leaves the active vendor as it is.
    openOn(id) {
        if (isEnabled(this._controller.config, id))
            this._controller.focusVendor(id);
        if (this.menu.isOpen) {
            this._cards.expandOnly(this._controller.activeId);
            return;
        }
        this._opening = true;
        this.menu.open();
        this._opening = false;
    }

    _onPopupOpen() {
        // The click of openOn() was not on the panel.
        if (!this._opening)
            this._focusClickedSegment();
        this._cards.expandOnly(this._controller.activeId);
        this.onRepaint();
        this._controller.rescanActivity().catch(warnOnFailure('session activity'));
        this._update.refresh().catch(warnOnFailure('update item'));
    }

    _onPopupClose() {
        this._tooltip.hide();
        this._cards.syncBusy();
        this._segments.paintAll();
    }

    // Runs on any destroy, from JS or from the shell tearing the panel down,
    // so nothing here may outlive the actor. The controller is the extension's.
    _onDestroy() {
        this._controller.detach(this);

        GLib.Source.remove(this._renderTimeoutId);
        // Before the menu closes on its way out.
        this.menu.disconnectObject(this);
        // The shell's destroy() would animate the close, and an expanded card
        // then has the disposed popup laid out again (a JS error).
        this.menu.close({animate: false});
        this._cancellable.cancel();
        this._tooltip.destroy();
        this._scheme.destroy();
        this._update.destroy();
        this._segments.destroy();
        this._cards.clear();

        super._onDestroy();
    }
});
