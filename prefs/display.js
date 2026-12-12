import Adw from 'gi://Adw';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {defaultTheme} from '../lib/theme.js';
import {VENDOR_LABELS} from '../lib/vendors.js';
import {switchRow, comboRow} from './widgets.js';
import {colorRow} from './color-row.js';

export function buildDisplayPage(settings, cleanups) {
    const page = new Adw.PreferencesPage();

    const displayGroup = new Adw.PreferencesGroup({title: _('Display')});
    // The schema enum nicks are ordered like VENDOR_IDS / VENDOR_LABELS, so the
    // combo index IS the enum value. Vendor labels are brand names, kept verbatim.
    displayGroup.add(comboRow(settings, 'primary-vendor', {
        title: _('Primary vendor'),
        subtitle: _('Shown on the panel when no vendor is pinned, opened first in the popup, and the scroll-cycle reset target'),
        labels: VENDOR_LABELS,
        read: () => settings.get_enum('primary-vendor'),
        write: i => settings.set_enum('primary-vendor', i),
    }, cleanups));
    displayGroup.add(switchRow(settings, 'show-vendor-icons', _('Show vendor logos')));
    page.add(displayGroup);

    const colorGroup = new Adw.PreferencesGroup({
        title: _('Severity colors'),
        description: _('Pick a color per severity tier. Reset returns a tier to its built-in default.'),
    });
    const theme = defaultTheme();
    // Translators: Low/Mid/High/Critical are usage-severity tier names.
    colorGroup.add(colorRow(settings, 'color-low', _('Low'), theme.green, cleanups));
    colorGroup.add(colorRow(settings, 'color-mid', _('Mid'), theme.yellow, cleanups));
    colorGroup.add(colorRow(settings, 'color-high', _('High'), theme.orange, cleanups));
    colorGroup.add(colorRow(settings, 'color-critical', _('Critical'), theme.red, cleanups));
    page.add(colorGroup);
    return page;
}
