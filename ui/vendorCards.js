import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {warnOnFailure} from '../lib/log.js';
import {enabledVendors} from '../lib/config-resolve.js';
import {vendorLabel} from '../lib/vendors.js';
import {rgbToHex} from '../lib/color.js';
import {luminance, legibleOnDark} from '../lib/theme.js';
import {VendorCard} from './vendorSection.js';
import {badgeSignature} from './panelSegments.js';

// The popup's cards, one per enabled vendor, at the top of `menu`, or
// the empty state with none.
export class VendorCards {
    // `vendorMark(id)` is the vendor's logo as `{gicon, color}`.
    constructor(controller, menu, tooltip, vendorMark, emptyState) {
        this._controller = controller;
        this._menu = menu;
        this._tooltip = tooltip;
        this._vendorMark = vendorMark;
        this._empty = emptyState.item;
        menu.addMenuItem(this._empty);
        this._cards = new Map();  // vendorId -> VendorCard
        this._signature = '';
        this._darkPopup = true;
    }

    ids() {
        return [...this._cards.keys()];
    }

    // [id, VendorCard] pairs, for tools/headless.sh probe.
    entries() {
        return this._cards.entries();
    }

    // The custom provider's name is its card title and the logos toggle swaps
    // every header icon, so either one rebuilds the cards too.
    _signatureOf(config) {
        return `${enabledVendors(config).join(',')}|${badgeSignature(config)}`;
    }

    maybeRebuild(config) {
        if (this._signatureOf(config) === this._signature)
            return false;
        this.rebuild(config);
        return true;
    }

    // Leaves the new cards empty: the caller renders them.
    rebuild(config) {
        for (const card of this._cards.values())
            card.item.destroy();
        this._cards.clear();

        enabledVendors(config).forEach((id, idx) => {
            const {gicon, color} = this._vendorMark(id);
            const card = new VendorCard({
                gicon,
                brandColor: color,
                name: vendorLabel(id, config),
                tooltip: this._tooltip,
                refreshLabel: _('Refresh now'),
                onRefresh: () => this._controller.refresh(id, {all: true}).catch(warnOnFailure('refresh')),
            });
            this._menu.addMenuItem(card.item, idx);
            this._cards.set(id, card);
        });

        this._empty.visible = this._cards.size === 0;
        this._signature = this._signatureOf(config);
        this.expandOnly(this._controller.activeId);
    }

    expandOnly(activeId) {
        for (const [id, card] of this._cards) {
            const want = id === activeId;
            if (card.item.menu.isOpen !== want)
                card.item.setSubmenuShown(want);
        }
    }

    setBusy(id, busy) {
        this._cards.get(id)?.setBusy(busy);
    }

    render(id) {
        const card = this._cards.get(id);
        if (!card)
            return;
        const textColor = color => this._textColor(color);
        const view = this._controller.cardView(id);
        card.setIncident(view.incident, textColor(view.incidentColor));
        if (view.model) {
            card.setModel(view.model, {showPace: this._controller.config.showPaceMarker, textColor});
        } else {
            if (view.plan)
                card.setPlan(view.plan);
            card.setMessage(view.message, textColor);
        }
    }

    // Palette colours are tuned for bars; as text on a dark popup they are
    // brightened until readable. A light popup keeps them as they are.
    _textColor(color) {
        return color && this._darkPopup ? legibleOnDark(color) : color;
    }

    // The shell theme is dark when its menu foreground is light.
    readPopupScheme() {
        const fg = this._menu.box.get_theme_node().get_foreground_color();
        this._darkPopup = luminance(rgbToHex(fg.red / 255, fg.green / 255, fg.blue / 255)) > 0.5;
    }

    // Forgets the cards; their actors go with the menu.
    clear() {
        this._cards.clear();
    }
}
