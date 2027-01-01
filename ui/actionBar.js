import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {mascotIcon} from './extensionIcon.js';
import {iconButton, setButtonBusy} from './tooltip.js';

// The popup footer: a status line on the left and icon-only buttons on the
// right, in one non-reactive row.
export class ActionBar {
    // `refresh` and `preferences` are each {iconName, label, onClick}.
    constructor(tooltip, extensionPath, {refresh, preferences}) {
        this._path = extensionPath;
        this._mood = null;
        this.item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        const box = new St.BoxLayout({style_class: 'aiusagebar-footer', x_expand: true});
        this._mascot = new St.Icon({style_class: 'aiusagebar-footer-mascot', y_align: Clutter.ActorAlign.CENTER, visible: false});
        box.add_child(this._mascot);
        this._status = new St.Label({
            style_class: 'aiusagebar-dim aiusagebar-footer-status',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        box.add_child(this._status);
        this._refresh = iconButton(tooltip, refresh);
        box.add_child(this._refresh);
        box.add_child(iconButton(tooltip, preferences));
        this.item.add_child(box);
    }

    // Held while any vendor is being fetched.
    setBusy(busy) {
        setButtonBusy(this._refresh, busy);
    }

    // `mood` is the mascot's beside the text, or null for no mascot.
    setStatus(text, mood) {
        this._status.text = text ?? '';
        if (mood === this._mood)
            return;
        this._mood = mood;
        this._mascot.gicon = mood && mascotIcon(this._path, mood);
        this._mascot.visible = mood !== null;
    }
}
