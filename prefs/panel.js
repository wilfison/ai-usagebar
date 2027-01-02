import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {prefsNav} from '../lib/prefs-nav.js';
import {withPinned} from '../lib/config-resolve.js';
import {providerName} from '../lib/vendors/custom/mapping.js';
import {switchRow, entryRow, boundSpinRow, choiceRow, onSetting} from './widgets.js';

function buildPinnedGroup(settings, cleanups) {
    const group = new Adw.PreferencesGroup({
        title: _('Vendors on the panel'),
        description: _('Each vendor switched on gets its own logo and label, side by side; clicking one opens the popup on it. With none on, the panel shows one vendor and scrolling cycles them. In the center area, extra vendors move the clock off center.'),
    });
    const vendors = prefsNav(_).find(section => section.id === 'vendors').items;
    const rows = vendors.map(({id, title}) => {
        // The custom provider's name is the user's text, never markup.
        const row = new Adw.SwitchRow({title, use_markup: false, active: settings.get_strv('panel-vendors').includes(id)});
        settings.bind(`${id}-enabled`, row, 'sensitive', Gio.SettingsBindFlags.GET);
        row.connect('notify::active', () => {
            const current = settings.get_strv('panel-vendors');
            const next = withPinned(current, id, row.active);
            if (next.join(',') !== current.join(','))
                settings.set_strv('panel-vendors', next);
        });
        group.add(row);
        return {id, row};
    });
    // The custom provider is pinned under the name the panel and popup show.
    const customRow = rows.find(({id}) => id === 'custom').row;
    const syncCustomTitle = () => {
        const raw = settings.get_string('custom-name');
        customRow.title = raw.trim() === '' ? _('Custom') : providerName(raw);
    };
    syncCustomTitle();
    onSetting(settings, 'custom-name', syncCustomTitle, cleanups);
    onSetting(settings, 'panel-vendors', () => {
        const pinned = settings.get_strv('panel-vendors');
        for (const {id, row} of rows) {
            if (row.active !== pinned.includes(id))
                row.active = pinned.includes(id);
        }
    }, cleanups);
    return group;
}

export function buildPanelPage(settings, cleanups) {
    const page = new Adw.PreferencesPage();
    const positionGroup = new Adw.PreferencesGroup({
        title: _('Panel position'),
        description: _('Changes apply immediately.'),
    });
    positionGroup.add(choiceRow(settings, 'panel-box', {
        title: _('Area'),
        labels: {
            left: _('Left'),
            center: _('Center (beside the clock)'),
            right: _('Right (beside the system menu)'),
        },
    }, cleanups));
    positionGroup.add(boundSpinRow(settings, 'panel-index', {
        title: _('Position within the area'),
        subtitle: _('0 is leftmost; in the center, 0 is left of the clock and 1 right of it'),
        step: 1,
        page: 1,
    }));
    page.add(positionGroup);

    const labelGroup = new Adw.PreferencesGroup({
        title: _('Panel label'),
        // Translators: the {token} names are literal placeholders the user
        // types: keep them verbatim, only translate the surrounding prose.
        description: _('Placeholders: {vendor_short} {session_pct}% {session_reset} {plan} {weekly_pct} {weekly_reset}'),
    });
    labelGroup.add(entryRow(settings, 'bar-format', _('Bar format')));
    labelGroup.add(switchRow(settings, 'show-pace-arrows', _('Pace arrows'),
        _('Ends the label with the session pace: ↑ ahead of pace, → on track, ↓ under. Skipped when the format already has a pace placeholder.')));
    labelGroup.add(switchRow(settings, 'panel-mascot', _('Mascot instead of the logo'),
        _('A face that follows the usage, from happy to broken at 100%. Best with a single vendor on the panel.')));
    page.add(labelGroup);

    page.add(buildPinnedGroup(settings, cleanups));
    return page;
}
