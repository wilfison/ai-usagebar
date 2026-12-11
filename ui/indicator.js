import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {warnOnFailure} from '../lib/controller.js';
import {enabledVendors} from '../lib/config-resolve.js';
import {vendorLabel, vendorIconName, GENERIC_ICON} from '../lib/vendors.js';
import {footerRow} from '../lib/vendors/section-common.js';
import {luminance, legibleOnDark} from '../lib/theme.js';
import {VendorCard} from './vendorSection.js';
import {ActionBar} from './actionBar.js';
import {Tooltip} from './tooltip.js';
import {PanelSegments, badgeSignature} from './panelSegments.js';
import {UpdateItem} from './updateItem.js';

const RERENDER_INTERVAL_S = 60;

// The panel button and its popup: a view of the extension's Controller
// (lib/controller.js), which outlives it. A panel move destroys only this.
export const Indicator = GObject.registerClass(
class Indicator extends PanelMenu.Button {
    // `box` is the panel box it is placed in.
    _init(controller, box, openPreferences, extensionPath, version) {
        const config = controller.config;
        // Centered like the clock's menu when beside it; _place() rebuilds on a box change.
        super._init(box === 'center' ? 0.5 : 0.0, 'ai-usagebar');

        // Pin the whole popup to a consistent width (see .aiusagebar-popup). Set
        // on the menu's item box so it holds regardless of which vendor sub-menu
        // is expanded, rather than on a per-section container nested in a submenu.
        this.menu.box.add_style_class_name('aiusagebar-popup');

        this._controller = controller;
        this._openPreferences = openPreferences;
        this._path = extensionPath;
        this._cancellable = new Gio.Cancellable();
        this._renderTimeoutId = null;
        this._destroyed = false;
        this._darkPopup = true;
        this._vendorItems = new Map();  // vendorId -> VendorCard
        this._enabledSig = '';

        this._segments = new PanelSegments(id => this._vendorGicon(id));
        this.add_child(this._segments.actor);

        this._tooltip = new Tooltip();

        // Per-vendor sub-sections are inserted above the separator on (re)build.
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._actions = new ActionBar(this._tooltip, [
            {iconName: 'view-refresh-symbolic', label: _('Refresh all'), onClick: () => controller.refreshAll().catch(warnOnFailure('refresh all'))},
            {iconName: 'preferences-system-symbolic', label: _('Preferences'), onClick: () => this._openPreferences?.()},
        ]);
        this.menu.addMenuItem(this._actions.item);
        this._update = new UpdateItem(version, this._cancellable);
        this.menu.addMenuItem(this._update.item);

        this._rebuildVendorSections(config);
        this._rebuildSegments(config);

        // Live countdowns: re-render the cards only while open.
        this.menu.connectObject('open-state-changed', (_m, open) => {
            if (this._destroyed)
                return;
            if (open)
                this._onPopupOpen();
            else
                this._onPopupClose();
        }, this);

        controller.attach(this);
        this.onUpdateDue();
    }

    // --- What the controller reports ---

    onBusy(id, busy) {
        this._vendorItems.get(id)?.setBusy(busy);
    }

    onVendorChanged(id) {
        if (this._destroyed)
            return;
        this._paintSegment(id);
        this._renderVendorSection(id);
    }

    // The poll set or the active vendor moved: follow with the cards and
    // segments, and paint the vendors that joined.
    onSync({added, activeChanged}) {
        const config = this._controller.config;
        this._maybeRebuildVendorSections(config);
        if (this._segments.maybeRebuild(config))
            this._paintSegments();
        for (const id of added)
            this._renderVendorSection(id);
        if (activeChanged)
            this._setActiveExpansion(this._controller.activeId);
    }

    // Repaint every panel segment and every card from the controller's state.
    onRepaint() {
        if (this._destroyed)
            return;
        try {
            this._paintSegments();
            for (const id of this._vendorItems.keys())
                this._renderVendorSection(id);
        } catch (e) {
            console.warn(`ai-usagebar: re-render failed: ${e}`);
        }
    }

    // Fire-and-forget on each poll tick: a rejection is only logged.
    onUpdateDue() {
        this._update.check(this._controller.config.updateCheck.enabled).catch(warnOnFailure('update check'));
    }

    // --- The view itself ---

    // Removes the GLib source stored in `this[field]`, if any.
    _clearSource(field) {
        if (this[field]) {
            GLib.Source.remove(this[field]);
            this[field] = null;
        }
    }

    // The custom provider's name is its card title and the logos toggle swaps
    // every header icon, so either one rebuilds the cards too.
    _enabledSignature(config) {
        return `${enabledVendors(config).join(',')}|${badgeSignature(config)}`;
    }

    _maybeRebuildVendorSections(config) {
        if (this._enabledSignature(config) !== this._enabledSig)
            this._rebuildVendorSections(config);
    }

    _rebuildVendorSections(config) {
        for (const card of this._vendorItems.values())
            card.item.destroy();
        this._vendorItems.clear();

        enabledVendors(config).forEach((id, idx) => {
            const card = new VendorCard({
                gicon: this._vendorGicon(id),
                name: vendorLabel(id, config),
                tooltip: this._tooltip,
                refreshLabel: _('Refresh now'),
                onRefresh: () => this._controller.refresh(id, {all: true}).catch(warnOnFailure('refresh')),
            });
            this.menu.addMenuItem(card.item, idx);
            this._vendorItems.set(id, card);
            this._renderVendorSection(id);
        });

        this._enabledSig = this._enabledSignature(config);
        this._setActiveExpansion(this._controller.activeId);
    }

    _renderVendorSection(id) {
        const card = this._vendorItems.get(id);
        if (!card)
            return;
        const view = this._controller.cardView(id);
        card.setIncident(view.incident, this._textColor(view.incidentColor));
        if (view.model) {
            card.setModel(view.model, {showPace: this._controller.config.showPaceMarker, textColor: c => this._textColor(c)});
        } else {
            if (view.plan)
                card.setPlan(view.plan);
            card.setMessage(view.message.text, {...view.message, color: this._textColor(view.message.color)});
        }
        this._updateStatus();
    }

    // The footer shows the most recent successful fetch among the cards.
    _updateStatus() {
        const latest = this._controller.latestFetch(this._vendorItems.keys());
        this._actions.setStatus(latest ? footerRow({fetchedAt: latest}, _).text : '');
    }

    // Palette colours are tuned for bars; as text on a dark popup they are
    // brightened until readable. A light popup keeps them as they are.
    _textColor(color) {
        return color && this._darkPopup ? legibleOnDark(color) : color;
    }

    // The shell theme is dark when its menu foreground is light.
    _readPopupScheme() {
        const fg = this.menu.box.get_theme_node().get_foreground_color();
        const hex = `#${[fg.red, fg.green, fg.blue].map(v => v.toString(16).padStart(2, '0')).join('')}`;
        this._darkPopup = luminance(hex) > 0.5;
    }

    _setActiveExpansion(activeId) {
        for (const [id, card] of this._vendorItems) {
            const want = id === activeId;
            if (card.item.menu.isOpen !== want)
                card.item.setSubmenuShown(want);
        }
    }

    vfunc_scroll_event(event) {
        if (this._destroyed)
            return Clutter.EVENT_PROPAGATE;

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
        this._setActiveExpansion(next);
        return Clutter.EVENT_STOP;
    }

    _rebuildSegments(config) {
        this._segments.rebuild(config);
        this._paintSegments();
    }

    _paintSegments() {
        for (const id of this._segments.ids())
            this._paintSegment(id);
    }

    _paintSegment(id) {
        const c = this._controller;
        this._segments.paint(id, c.shownResult(id), {config: c.config, theme: c.theme});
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

    _onPopupOpen() {
        this._focusClickedSegment();
        this._setActiveExpansion(this._controller.activeId);
        this._readPopupScheme();
        this.onRepaint();
        this._controller.rescanActivity().catch(warnOnFailure('session activity'));
        if (this._renderTimeoutId)
            return;
        this._renderTimeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, RERENDER_INTERVAL_S, () => {
            this.onRepaint();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _onPopupClose() {
        this._clearSource('_renderTimeoutId');
        this._tooltip.hide();
    }

    // Symbolic name (-symbolic.svg) so St recolors it to the menu foreground;
    // a plain icon would render its currentColor as black and vanish in dark.
    _vendorGicon(id = null) {
        const name = id !== null && this._controller.config.showVendorIcons ? vendorIconName(id) : GENERIC_ICON;
        const f = Gio.File.new_for_path(GLib.build_filenamev([this._path, 'icons', `${name}.svg`]));
        return new Gio.FileIcon({file: f});
    }

    // Runs on any destroy, from JS or from the shell tearing the panel down,
    // so nothing here may outlive the actor. The controller is the extension's.
    _onDestroy() {
        this._destroyed = true;
        this._controller.detach(this);

        this._clearSource('_renderTimeoutId');
        this.menu.disconnectObject(this);
        this._cancellable.cancel();
        this._tooltip.destroy();
        this._update.destroy();
        this._segments.destroy();
        this._vendorItems.clear();

        super._onDestroy();
    }
});
