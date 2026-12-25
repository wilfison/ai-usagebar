import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {fillBody, fillMessage, markIncident, planText, tintIcon} from './cardBody.js';
import {column, label} from './cardRows.js';
import {iconButton} from './tooltip.js';

// One provider in the popup: an expandable header (logo, name, plan, refresh)
// over a rounded body repainted on every render. It owns no prose: every
// string comes from the caller or the section model.
export class VendorCard {
    // `refreshLabel` names the header button; `onRefresh` runs on its click.
    // `brandColor` tints the logo, or null leaves it the text colour.
    constructor({gicon, brandColor = null, name, tooltip, refreshLabel, onRefresh}) {
        this._name = name;
        this._brandColor = brandColor;
        this._updated = '';

        this.item = new PopupMenu.PopupSubMenuMenuItem(name, true);
        this.item.icon.gicon = gicon;
        tintIcon(this.item.icon, brandColor);
        this.item.label.add_style_class_name('aiusagebar-vendor-name');

        this._plan = label('', {styleClass: 'aiusagebar-dim aiusagebar-vendor-plan'});
        this.item.insert_child_above(this._plan, this.item.label);
        this._refresh = iconButton(tooltip, {
            iconName: 'view-refresh-symbolic',
            label: refreshLabel,
            onClick: onRefresh,
            tooltipText: () => (this._updated ? `${refreshLabel}\n${this._updated}` : refreshLabel),
        });
        // Last but one: the expander arrow stays at the end of the header.
        this.item.insert_child_at_index(this._refresh, this.item.get_n_children() - 1);

        this._body = column({x_expand: true, style_class: 'aiusagebar-card'});
        const holder = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        holder.add_child(this._body);
        this.item.menu.addMenuItem(holder);
    }

    // A status page incident, or null for none.
    setIncident(incident, color) {
        markIncident({nameLabel: this.item.label, icon: this.item.icon},
            {name: this._name, brandColor: this._brandColor, incident, color});
    }

    // The header button is held while this vendor's fetch is in flight.
    setBusy(busy) {
        this._refresh.reactive = !busy;
        this._refresh.can_focus = !busy;
        if (busy)
            this._refresh.add_style_class_name('aiusagebar-dim');
        else
            this._refresh.remove_style_class_name('aiusagebar-dim');
    }

    setPlan(plan) {
        this._plan.text = planText(plan, this._name);
    }

    // A one-line body (loading, no data, an error), from a text row. The plan
    // and the last update stay as they were.
    setMessage(textRow, textColor) {
        fillMessage(this._body, textRow, textColor);
    }

    setModel(model, opts) {
        this.setPlan(model.title);
        this._updated = model.rows.find(r => r.kind === 'footer')?.text ?? '';
        fillBody(this._body, model.rows, opts);
    }
}
