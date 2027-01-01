import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {popupRows} from '../lib/card-model.js';
import {fillBody, fillMessage, markIncident, planText, tint} from './cardBody.js';
import {column, label} from './cardRows.js';
import {iconButton, setButtonSpinning} from './tooltip.js';

const REFRESH_ICON = 'view-refresh-symbolic';

function buttonsIn(actor) {
    return actor.get_children().flatMap(child => (child instanceof St.Button ? [child] : buttonsIn(child)));
}

// One provider in the popup: an expandable header (logo, name, plan, refresh)
// over a rounded body repainted on every render. It owns no prose: every
// string comes from the caller or the section model.
export class VendorCard {
    // `refreshLabel` names the header button; `onRefresh` runs on its click
    // or on F5 over the focused header, `onExpand` each time the card opens.
    // `dashboard` is the `{label, onClick}` of the button before it, or null.
    // `brandColor` tints the logo, or null leaves it the text colour.
    constructor({gicon, brandColor = null, name, tooltip, dashboard, refreshLabel, onRefresh, onExpand}) {
        this._name = name;
        this._brandColor = brandColor;
        this._updated = '';
        this._drawn = null;

        this.item = new PopupMenu.PopupSubMenuMenuItem(name, true);
        this.item.icon.gicon = gicon;
        tint(this.item.icon, brandColor);
        this.item.label.add_style_class_name('aiusagebar-vendor-name');

        this._plan = label('', {styleClass: 'aiusagebar-dim aiusagebar-vendor-plan'});
        this.item.insert_child_above(this._plan, this.item.label);
        this._summary = label('', {styleClass: 'aiusagebar-vendor-summary'});
        this._summary.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this._refresh = iconButton(tooltip, {
            iconName: REFRESH_ICON,
            label: refreshLabel,
            onClick: onRefresh,
            tooltipText: () => [`${refreshLabel} (F5)`, this._updated].filter(Boolean).join('\n'),
        });
        // The focus stops at the header as a whole, never at a button in it.
        this.item.connect('key-press-event', (_item, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_F5)
                return Clutter.EVENT_PROPAGATE;
            if (this._refresh.reactive)
                onRefresh();
            return Clutter.EVENT_STOP;
        });
        // Before the last child: the expander arrow stays at the end of the header.
        const open = dashboard ? [iconButton(tooltip, {iconName: 'web-browser-symbolic', ...dashboard})] : [];
        for (const actor of [this._summary, ...open, this._refresh])
            this.item.insert_child_at_index(actor, this.item.get_n_children() - 1);
        this.item.menu.connect('open-state-changed', (_menu, open) => {
            this._syncSummary();
            if (open)
                onExpand();
        });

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

    // The header button is held, with a spinner, while this vendor's fetch is in
    // flight. False once the popup closes, whatever the fetch does.
    setBusy(busy) {
        setButtonSpinning(this._refresh, REFRESH_ICON, busy);
    }

    // The usage at a glance, only while collapsed: the expanded card says it
    // in full right below.
    setSummary({text}, color) {
        this._summary.text = text;
        tint(this._summary, color);
        this._syncSummary();
    }

    _syncSummary() {
        this._summary.visible = this._summary.text !== '' && !this.item.menu.isOpen;
    }

    setPlan(plan) {
        this._plan.text = planText(plan, this._name);
    }

    // The shell decides this only as the card opens, which may be before its
    // rows are there.
    setScrollable(scrollable) {
        const {actor} = this.item.menu;
        actor.vscrollbar_policy = scrollable ? St.PolicyType.AUTOMATIC : St.PolicyType.NEVER;
        if (scrollable)
            actor.add_style_pseudo_class('scrolled');
        else
            actor.remove_style_pseudo_class('scrolled');
    }

    // A one-line body (loading, no data, an error), from a text row. The plan
    // and the last update stay as they were.
    setMessage(textRow, opts) {
        this._draw(textRow, opts, () => fillMessage(this._body, textRow, opts));
    }

    // The same rows are left alone, so a button among them keeps its focus and
    // its state; with new ones the focus moves to the button of the same name.
    _draw(rows, opts, fill) {
        const drawn = JSON.stringify([rows, opts.showPace, opts.dark]);
        if (drawn === this._drawn)
            return;
        this._drawn = drawn;
        const focused = global.stage.get_key_focus();
        const name = focused && this._body.contains(focused) ? focused.accessible_name : null;
        fill();
        if (name)
            buttonsIn(this._body).find(button => button.accessible_name === name)?.grab_key_focus();
    }

    // `view` is the controller's cardView(), with a model.
    setModel(view, opts) {
        const {model} = view;
        this.setPlan(model.title);
        // The notice dates an old reading in full, the footer has the time alone.
        this._updated = view.notice?.text ?? model.rows.find(r => r.kind === 'footer')?.text ?? '';
        const rows = popupRows(view);
        this._draw(rows, opts, () => fillBody(this._body, rows, opts));
    }
}
