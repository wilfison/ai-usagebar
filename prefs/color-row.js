import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gtk from 'gi://Gtk';

import {rgbToHex} from '../lib/color.js';
import {onSetting, resetButton} from './widgets.js';

export function colorRow(settings, key, title, defaultHex, cleanups) {
    const row = new Adw.ActionRow({title});
    const button = new Gtk.ColorDialogButton({dialog: new Gtk.ColorDialog({with_alpha: false}), valign: Gtk.Align.CENTER});
    const reset = resetButton();

    let syncing = false;
    const resync = () => {
        const value = settings.get_string(key);
        const rgba = new Gdk.RGBA();
        if (!value || !rgba.parse(value))
            rgba.parse(defaultHex);
        syncing = true;
        button.set_rgba(rgba);
        syncing = false;
        reset.sensitive = value !== '';
    };

    button.connect('notify::rgba', () => {
        if (syncing)
            return;
        const {red, green, blue} = button.get_rgba();
        const hex = rgbToHex(red, green, blue);
        if (settings.get_string(key) !== hex)
            settings.set_string(key, hex);
    });
    reset.connect('clicked', () => settings.set_string(key, ''));
    onSetting(settings, key, resync, cleanups);

    resync();
    row.add_suffix(button);
    row.add_suffix(reset);
    return row;
}
