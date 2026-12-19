import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {buildRow, buildTextLine, column, label} from './cardRows.js';
import {iconButton} from './tooltip.js';

// A heading and the loose lines under it read as one block, set tighter than
// the metrics around it. A heading or a spacer starts a new one.
const LOOSE_KINDS = new Set(['text', 'group-heading', 'grouped']);
const BLOCK_BREAKS = new Set(['group-heading', 'spacer']);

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
        this._tintIcon(brandColor);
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

    _tintIcon(color) {
        this.item.icon.set_style(color ? `color: ${color};` : null);
    }

    // A status page incident colours the name and the logo, over its brand
    // colour, and marks the name; null clears them.
    setIncident(incident, color) {
        const tone = incident && color ? color : null;
        this.item.label.text = incident ? `${this._name} ▲` : this._name;
        this.item.label.set_style(tone ? `color: ${tone};` : null);
        this._tintIcon(tone ?? this._brandColor);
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

    // A plan that only repeats the vendor name is left out.
    setPlan(plan) {
        const text = plan ?? '';
        this._plan.text = text.toLowerCase() === this._name.toLowerCase() ? '' : text;
    }

    // A one-line body (loading, no data, an error), from a text row. The plan
    // and the last update stay as they were.
    setMessage(textRow, textColor) {
        this._body.destroy_all_children();
        this._body.add_child(buildTextLine(textRow, {textColor}));
    }

    setModel(model, opts) {
        this._body.destroy_all_children();
        this.setPlan(model.title);
        this._updated = model.rows.find(r => r.kind === 'footer')?.text ?? '';
        // After a failed refresh this card is older than the popup footer says.
        const failed = model.rows.some(r => r.kind === 'http-error');

        let block = null;
        for (const r of model.rows) {
            if (BLOCK_BREAKS.has(r.kind))
                block = null;
            const widget = r.kind === 'footer' && !failed ? null : buildRow(r, opts);
            if (!widget)
                continue;
            if (LOOSE_KINDS.has(r.kind)) {
                block ??= this._addBlock();
                block.add_child(widget);
            } else {
                block = null;
                this._body.add_child(widget);
            }
        }
    }

    _addBlock() {
        const block = column({x_expand: true, style_class: 'aiusagebar-block'});
        this._body.add_child(block);
        return block;
    }
}
