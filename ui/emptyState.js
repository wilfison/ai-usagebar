import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {Mood} from '../lib/mood.js';
import {column} from './cardRows.js';
import {mascotIcon} from './extensionIcon.js';

// The texts of the empty state, which the desktop widget shows too.
export function emptyTexts() {
    return {title: _('No vendors enabled'), hint: _('Turn on the ones you use in the preferences.')};
}

// What the popup shows in place of the cards with no vendor enabled: the
// mascot, what is missing and the button that fixes it.
export class EmptyState {
    constructor(extensionPath, openPreferences) {
        this.item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        const {title, hint} = emptyTexts();
        const box = column({style_class: 'aiusagebar-empty', x_expand: true});
        box.add_child(new St.Icon({gicon: mascotIcon(extensionPath, Mood.HAPPY), icon_size: 96, x_align: Clutter.ActorAlign.CENTER}));
        box.add_child(new St.Label({text: title, style_class: 'aiusagebar-vendor-name', x_align: Clutter.ActorAlign.CENTER}));
        box.add_child(new St.Label({text: hint, style_class: 'aiusagebar-dim', x_align: Clutter.ActorAlign.CENTER}));
        const button = new St.Button({
            style_class: 'aiusagebar-empty-button',
            label: _('Preferences'),
            can_focus: true,
            x_align: Clutter.ActorAlign.CENTER,
        });
        button.connect('clicked', () => openPreferences());
        box.add_child(button);
        this.item.add_child(box);
    }
}
