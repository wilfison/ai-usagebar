import GLib from 'gi://GLib';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {enabledVendors} from '../lib/config-resolve.js';
import {warnOnFailure} from '../lib/log.js';
import {vendorLabel} from '../lib/vendors.js';
import {widgetTab} from '../lib/widget-model.js';
import {column} from './cardRows.js';
import {emptyTexts} from './emptyState.js';
import {badgeSignature} from './panelSegments.js';
import {ShellScheme} from './shellScheme.js';
import {iconButton, setButtonBusy, Tooltip} from './tooltip.js';
import {vendorMarks} from './vendorMark.js';
import {WidgetPlace} from './widgetPlace.js';
import {WidgetScroll} from './widgetScroll.js';
import {WidgetSection} from './widgetSection.js';
import {WidgetTabs} from './widgetTabs.js';

const RERENDER_INTERVAL_S = 60;
// The second class has Blur my Shell blur the card as it does a menu.
const CARD_CLASS = 'aiusagebar-widget bms-popup-blur-target';

// The usage card on the desktop: a second view of the extension's Controller
// (lib/controller.js), beside the panel indicator and independent of it. It
// exists only while `desktop-widget` is on. It has no onSync: the controller
// always calls onRepaint right after.
export class DesktopWidget {
    constructor(controller, openPreferences, extensionPath) {
        this._controller = controller;
        this._openPreferences = openPreferences;
        this._vendorMark = vendorMarks(controller, extensionPath);
        this._tooltip = new Tooltip();
        this._scheme = new ShellScheme(() => this.onRepaint());
        this._tab = null;               // the tab picked, kept apart from `active-vendor`
        this._tabs = null;
        this._scroll = null;
        this._refresh = null;
        this._sections = new Map();     // vendorId -> WidgetSection
        this._signature = null;
        // Reactive, so a click on it does not reach the desktop below.
        this._card = column({style_class: CARD_CLASS, reactive: true});
        this._paint();
        this._place = new WidgetPlace(this._card, () => controller.config.desktopWidget,
            (...area) => this._scroll?.fit(this._card, ...area));
        controller.attach(this);
        this._timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, RERENDER_INTERVAL_S, () => {
            this._onTick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    // --- What the controller reports ---

    onBusy() {
        this._syncRefresh();
    }

    onVendorChanged(id) {
        this._render(id);
        this._place.queue();
    }

    onRepaint() {
        this._paint();
        this._place.queue();
    }

    // --- The view itself ---

    // The countdowns move with no request. The sessions, drawn only with
    // details, are read from disk, as the popup does when it opens.
    _onTick() {
        for (const id of this._sections.keys())
            this._render(id);
        this._place.queue();
        if (this._controller.config.desktopWidget.showDetails)
            this._controller.rescanActivity().catch(warnOnFailure('session activity'));
    }

    _paint() {
        const {config} = this._controller;
        // Not set as a whole: Blur my Shell adds classes of its own.
        const [on, off] = this._scheme.isDark ? ['dark', 'light'] : ['light', 'dark'];
        this._card.remove_style_class_name(`aiusagebar-widget-${off}`);
        this._card.add_style_class_name(`aiusagebar-widget-${on}`);
        const ids = enabledVendors(config);
        // What the actors are made of; anything else is only drawn again.
        const signature = `${config.desktopWidget.layout}|${ids.join(',')}|${badgeSignature(config)}`;
        if (signature !== this._signature) {
            this._signature = signature;
            this._rebuild(ids);
        }
        this._syncRefresh();
        for (const id of this._sections.keys())
            this._render(id);
    }

    _rebuild(ids) {
        this._card.destroy_all_children();
        this._sections.clear();
        this._tabs = null;
        this._scroll = null;
        this._refresh = null;
        if (ids.length === 0) {
            this._buildEmpty();
            return;
        }
        this._refresh = iconButton(this._tooltip, {
            iconName: 'view-refresh-symbolic',
            label: _('Refresh now'),
            onClick: () => this._controller.refreshAll().catch(warnOnFailure('refresh all')),
        });
        const buttons = [this._refresh, this._preferencesButton()];
        if (this._controller.config.desktopWidget.layout === 'list')
            this._buildList(ids, buttons);
        else
            this._buildTabs(ids, buttons);
    }

    _buildList(ids, buttons) {
        ids.forEach((id, i) => this._bind(id, new WidgetSection(i === 0 ? buttons : [])));
        const sections = [...this._sections.values()];
        this._scroll = new WidgetScroll(sections);
        this._card.add_child(sections[0].header);
        this._card.add_child(this._scroll.actor);
    }

    _buildTabs(ids, buttons) {
        const section = new WidgetSection(buttons);
        this._card.add_child(section.header);
        if (ids.length > 1) {
            this._tabs = new WidgetTabs(ids.map(id => ({id, name: vendorLabel(id, this._controller.config)})),
                id => this._select(id, section));
            this._card.add_child(this._tabs.actor);
        }
        this._scroll = new WidgetScroll([section]);
        this._card.add_child(this._scroll.actor);
        this._show(widgetTab(ids, this._tab), section);
    }

    _buildEmpty() {
        const {title, hint} = emptyTexts();
        const section = new WidgetSection([this._preferencesButton()]);
        section.setVendor(title, this._vendorMark(null));
        section.render({message: {kind: 'text', text: hint, tone: 'dim'}, incident: null, incidentColor: null},
            {details: false, dark: this._scheme.isDark});
        this._card.add_child(section.header);
        this._card.add_child(section.body);
    }

    _preferencesButton() {
        return iconButton(this._tooltip, {
            iconName: 'preferences-system-symbolic',
            label: _('Preferences'),
            onClick: this._openPreferences,
        });
    }

    _select(id, section) {
        this._show(id, section);
        this._render(id);
        this._scroll.toTop();
        this._place.queue();
    }

    // Moves the one section of the tabs layout to vendor `id`.
    _show(id, section) {
        this._tab = id;
        this._tabs?.select(id);
        this._sections.clear();
        this._bind(id, section);
    }

    _bind(id, section) {
        section.setVendor(vendorLabel(id, this._controller.config), this._vendorMark(id));
        this._sections.set(id, section);
    }

    _render(id) {
        const {config} = this._controller;
        this._sections.get(id)?.render(this._controller.cardView(id), {
            details: config.desktopWidget.showDetails,
            showPace: config.showPaceMarker,
            dark: this._scheme.isDark,
        });
    }

    // Held while any provider of the card is being fetched.
    _syncRefresh() {
        if (this._refresh)
            setButtonBusy(this._refresh, enabledVendors(this._controller.config).some(id => this._controller.isBusy(id)));
    }

    destroy() {
        this._controller.detach(this);
        GLib.Source.remove(this._timeoutId);
        this._scheme.destroy();
        this._place.destroy();
        this._tooltip.destroy();
    }
}
