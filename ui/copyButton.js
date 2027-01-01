import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {vformat} from '../lib/format.js';
import {iconButton} from './tooltip.js';

const DONE_MS = 2000;

// A button that puts `text` on the clipboard, and shows for a moment that it did.
export function copyButton(tooltip, text) {
    let timeoutId = null;
    const stop = () => {
        if (timeoutId)
            GLib.Source.remove(timeoutId);
        timeoutId = null;
    };
    const button = iconButton(tooltip, {
        iconName: 'edit-copy-symbolic',
        // Translators: %s is a command to run in a terminal, e.g. `claude`.
        label: vformat(_('Copy %s'), text),
        onClick: () => {
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
            stop();
            button.child.icon_name = 'object-select-symbolic';
            timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DONE_MS, () => {
                timeoutId = null;
                button.child.icon_name = 'edit-copy-symbolic';
                return GLib.SOURCE_REMOVE;
            });
        },
    });
    button.y_align = Clutter.ActorAlign.CENTER;
    button.connect('destroy', stop);
    return button;
}
