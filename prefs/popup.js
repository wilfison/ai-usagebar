import Adw from 'gi://Adw';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {switchRow, entryRow} from './widgets.js';
import {shortcutRow} from './shortcut-row.js';

export function buildPopupPage(settings, cleanups) {
    const page = new Adw.PreferencesPage();
    const popupGroup = new Adw.PreferencesGroup({
        title: _('Popup'),
        // Translators: the {token} names are literal placeholders the user
        // types: keep them verbatim, only translate the surrounding prose.
        description: _('Optional extra lines shown above the popup. Empty uses the built-in layout. Placeholders: {plan} {session_pct} {session_reset} {weekly_pct} {weekly_reset}'),
    });
    popupGroup.add(entryRow(settings, 'tooltip-format', _('Popup format')));
    popupGroup.add(switchRow(settings, 'show-pace-marker', _('Show pace marker'),
        _('A tick at how much of the window has passed. Usage past it turns orange or red when it would run out before the reset.')));
    popupGroup.add(switchRow(settings, 'usage-trend', _('Show usage trend'),
        _('A line of recent readings under each usage window, kept in the local cache')));
    popupGroup.add(shortcutRow(settings, 'toggle-menu', _('Shortcut to open'), cleanups));
    page.add(popupGroup);
    return page;
}
