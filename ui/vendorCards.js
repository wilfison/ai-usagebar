import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {warnOnFailure} from '../lib/log.js';
import {enabledVendors} from '../lib/config-resolve.js';
import {vformat} from '../lib/format.js';
import {vendorDashboardUrl, vendorLabel} from '../lib/vendors.js';
import {textColorOn} from './cardBody.js';
import {copyButton} from './copyButton.js';
import {rowButton} from './tooltip.js';
import {VendorCard} from './vendorSection.js';
import {badgeSignature} from './panelSegments.js';

// The popup's cards, one per enabled vendor, at the top of `menu`, or
// the empty state with none.
export class VendorCards {
    // `vendorMark(id)` is the vendor's logo as `{gicon, color}`; `scheme` the
    // ShellScheme; `openUrl(url)` leaves the popup for the browser.
    constructor(controller, menu, {tooltip, scheme, vendorMark, openUrl, emptyState}) {
        this._controller = controller;
        this._menu = menu;
        this._tooltip = tooltip;
        this._scheme = scheme;
        this._vendorMark = vendorMark;
        this._openUrl = openUrl;
        this._empty = emptyState.item;
        menu.addMenuItem(this._empty);
        this._cards = new Map();  // vendorId -> VendorCard
        this._signature = '';
        this._following = false;  // while expandOnly() moves the cards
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
            const name = vendorLabel(id, config);
            const card = new VendorCard({
                gicon,
                brandColor: color,
                name,
                tooltip: this._tooltip,
                dashboard: vendorDashboardUrl(id, config) && {
                    label: vformat(_('Open %s dashboard'), name),
                    // Read on the click: the region may have changed.
                    onClick: () => this._openUrl(vendorDashboardUrl(id, this._controller.config)),
                },
                // Translators: %s is a provider, e.g. Anthropic.
                refreshLabel: vformat(_('Refresh %s'), name),
                onRefresh: () => this._controller.refresh(id, {all: true}).catch(warnOnFailure('refresh')),
                // Only for the person: a scroll passes through vendors, and
                // fetches the one it rests on.
                onExpand: () => {
                    if (!this._following)
                        this._controller.ensureLoaded(id);
                },
            });
            this._menu.addMenuItem(card.item, idx);
            this._cards.set(id, card);
        });

        this._empty.visible = this._cards.size === 0;
        this._signature = this._signatureOf(config);
        this.expandOnly(this._controller.activeId);
    }

    expandOnly(activeId) {
        this._following = true;
        for (const [id, card] of this._cards) {
            const want = id === activeId;
            if (card.item.menu.isOpen !== want)
                card.item.setSubmenuShown(want);
        }
        this._following = false;
    }

    // A closed popup has no spinner, whatever is in flight.
    syncBusy() {
        for (const [id, card] of this._cards)
            card.setBusy(this._menu.isOpen && this._controller.isBusy(id));
    }

    render(id) {
        const card = this._cards.get(id);
        if (!card)
            return;
        const dark = this._scheme.isDark;
        const textColor = textColorOn(dark);
        const opts = {
            showPace: this._controller.config.showPaceMarker,
            dark,
            textColor,
            withAction: (line, {copyText, url, text}) => {
                if (copyText)
                    line.add_child(copyButton(this._tooltip, copyText));
                return url ? rowButton(line, {label: text, onClick: () => this._openUrl(url)}) : line;
            },
        };
        const view = this._controller.cardView(id);
        card.setIncident(view.incident, textColor(view.incidentColor));
        card.setSummary(view.summary, textColor(view.summary.color));
        if (view.model) {
            card.setModel(view, opts);
        } else {
            if (view.plan)
                card.setPlan(view.plan);
            card.setMessage(view.message, opts);
        }
        if (card.item.menu.isOpen)
            card.setScrollable(this._isOverflowing());
    }

    // Whether the popup is taller than the shell lets it be.
    _isOverflowing() {
        const {actor} = this._menu;
        const max = actor.get_theme_node().get_max_height();
        return max >= 0 && actor.get_preferred_height(-1)[1] >= max;
    }

    // Forgets the cards; their actors go with the menu.
    clear() {
        this._cards.clear();
    }
}
