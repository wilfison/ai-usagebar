import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {vformat} from '../lib/format.js';
import {Mood, mascotIconName} from '../lib/mood.js';
import {RELEASES_PAGE_URL} from '../lib/update-check.js';

const UPSTREAM = 'akitaonrails/ai-usagebar';

function linkRow(title, uri, subtitle = null) {
    const row = new Adw.ActionRow({title, activatable: true, tooltip_text: uri});
    if (subtitle)
        row.subtitle = subtitle;
    row.add_suffix(new Gtk.Image({icon_name: 'adw-external-link-symbolic'}));
    row.connect('activated', () => new Gtk.UriLauncher({uri}).launch(row.get_root(), null, (launcher, res) => {
        try {
            launcher.launch_finish(res);
        } catch (e) {
            console.warn(`ai-usagebar: could not open ${uri}: ${e.message}`);
        }
    }));
    return row;
}

function headerGroup(path, metadata) {
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6});
    box.append(new Gtk.Image({
        gicon: new Gio.FileIcon({file: Gio.File.new_for_path(GLib.build_filenamev([path, 'icons', `${mascotIconName(Mood.HAPPY)}.svg`]))}),
        pixel_size: 128,
    }));
    // The name is a brand name: keep it untranslated.
    box.append(new Gtk.Label({label: metadata.name, css_classes: ['title-1']}));
    // Translators: %s is the version number, as in "Version 1.15.0".
    box.append(new Gtk.Label({label: vformat(_('Version %s'), metadata['version-name']), css_classes: ['dim-label']}));
    const group = new Adw.PreferencesGroup();
    group.add(box);
    return group;
}

// `path` is the extension's directory and `metadata` its metadata.json.
export function buildAboutPage(path, metadata) {
    const page = new Adw.PreferencesPage();
    page.add(headerGroup(path, metadata));

    const links = new Adw.PreferencesGroup();
    links.add(linkRow(_('Source code'), metadata.url));
    links.add(linkRow(_('Release notes'), RELEASES_PAGE_URL));
    links.add(linkRow(_('Report a problem'), `${metadata.url}/issues`));
    page.add(links);

    const credits = new Adw.PreferencesGroup();
    // Translators: the row's subtitle is the project that inspired this one.
    credits.add(linkRow(_('Inspired by'), `https://github.com/${UPSTREAM}`, UPSTREAM));
    credits.add(linkRow(_('License'), `${metadata.url}/blob/main/LICENSE`, 'MIT'));
    page.add(credits);
    return page;
}
