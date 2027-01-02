import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {DETECT_REVISION_KEY} from '../lib/detect.js';
import {vformat} from '../lib/format.js';
import {schemaRange} from '../lib/prefs-pages.js';
import {KEYRING_SECRETS} from '../lib/secrets.js';
import {switchRow, boundSpinRow, onSetting} from './widgets.js';

function refreshGroup(settings) {
    const group = new Adw.PreferencesGroup({
        title: _('Refresh'),
        // Translators: %d is the minimum refresh interval in seconds.
        description: vformat(_('Minimum %d s: the upstream endpoints rate-limit below that.'),
            schemaRange(settings.settings_schema, 'refresh-interval').lower),
    });
    group.add(boundSpinRow(settings, 'refresh-interval', {
        title: _('Refresh interval (seconds)'),
        step: 60,
        page: 300,
    }));
    return group;
}

// How much unused quota to warn about, and how long before the reset. They
// matter only while both switches are on.
function unusedLimitRows(settings, cleanups) {
    const rows = [
        boundSpinRow(settings, 'unused-alert-percent', {
            title: _('Projected unused quota (%)'),
            step: 5,
            page: 10,
        }),
        boundSpinRow(settings, 'unused-alert-hours', {
            title: _('Hours before the weekly reset'),
            step: 1,
            page: 12,
        }),
    ];
    const sync = () => {
        const on = settings.get_boolean('notify-enabled') && settings.get_boolean('unused-alert-enabled');
        for (const row of rows)
            row.sensitive = on;
    };
    onSetting(settings, 'notify-enabled', sync, cleanups);
    onSetting(settings, 'unused-alert-enabled', sync, cleanups);
    sync();
    return rows;
}

function notifyGroup(settings, cleanups) {
    const group = new Adw.PreferencesGroup({
        title: _('Notifications'),
        description: _('Show a desktop notification the first time a usage window reaches the threshold. It re-arms when usage drops 7 points below it or the window resets, and warns 48 hours before a reset credit expires.'),
    });
    group.add(switchRow(settings, 'notify-enabled', _('Notify on high usage')));
    group.add(boundSpinRow(settings, 'notify-threshold', {
        title: _('Notification threshold (%)'),
        step: 5,
        page: 10,
    }));
    const unusedSwitch = switchRow(settings, 'unused-alert-enabled', _('Warn about unused weekly quota'),
        _('Once per week, when the weekly quota will reset with much of it unused'));
    settings.bind('notify-enabled', unusedSwitch, 'sensitive', Gio.SettingsBindFlags.GET);
    group.add(unusedSwitch);
    for (const row of unusedLimitRows(settings, cleanups))
        group.add(row);
    return group;
}

function updateGroup(settings) {
    const group = new Adw.PreferencesGroup({title: _('Updates')});
    group.add(switchRow(settings, 'update-check-enabled', _('Check for updates'),
        _('Once a day, ask GitHub whether a newer release exists, and notify you when it does')));
    const installSwitch = switchRow(settings, 'update-install-enabled', _('Install updates from the notification'),
        _('Add an Update button that downloads and installs the latest release from GitHub'));
    settings.bind('update-check-enabled', installSwitch, 'sensitive', Gio.SettingsBindFlags.GET);
    group.add(installSwitch);
    return group;
}

function statusGroup(settings) {
    const group = new Adw.PreferencesGroup({title: _('Service status')});
    group.add(switchRow(settings, 'provider-status', _('Show provider status'),
        _('Mark Claude and Codex when their official status page reports a problem')));
    return group;
}

function confirmResetAll(settings, secrets, parent) {
    const dialog = new Adw.AlertDialog({
        heading: _('Reset all settings?'),
        body: _('This restores every setting to its built-in default and deletes the saved API keys, from the keyring too. It cannot be undone.'),
    });
    dialog.add_response('cancel', _('Cancel'));
    dialog.add_response('reset', _('Reset'));
    dialog.set_response_appearance('reset', Adw.ResponseAppearance.DESTRUCTIVE);
    // Not before the text is final.
    dialog.set_response_enabled('reset', false);
    secrets.keepsCopies().then(kept => {
        if (kept)
            dialog.body = _('This restores every setting to its built-in default and deletes the API keys stored as plain text. It cannot be undone. The keyring is locked or unavailable, so the API keys kept in it stay there.');
    }).catch(e => console.warn(`ai-usagebar: reading the keyring state failed: ${e.message}`))
        .finally(() => dialog.set_response_enabled('reset', true));
    dialog.set_default_response('cancel');
    dialog.set_close_response('cancel');
    dialog.connect('response', (_d, response) => {
        if (response !== 'reset')
            return;
        // The keyring copies first: the reset clears the list naming them.
        // Copies a locked keyring kept stay listed, so none is left unnamed.
        secrets.clearAll().catch(e => {
            console.warn(`ai-usagebar: clearing the keyring failed: ${e.message}`);
            return settings.get_strv(KEYRING_SECRETS);
        }).then(left => {
            for (const key of settings.settings_schema.list_keys()) {
                if (key !== DETECT_REVISION_KEY)
                    settings.reset(key);
            }
            if (left.length > 0)
                settings.set_strv(KEYRING_SECRETS, left);
            // Last: it makes the extension look for credentials again.
            settings.reset(DETECT_REVISION_KEY);
        });
    });
    dialog.present(parent);
}

function resetGroup(settings, secrets) {
    const group = new Adw.PreferencesGroup({
        title: _('Reset'),
        description: _('Restore every setting (vendor toggles, paths, keys, formats, and colors) to its built-in default.'),
    });
    const resetRow = new Adw.ButtonRow({title: _('Reset all settings')});
    resetRow.add_css_class('destructive-action');
    resetRow.connect('activated', () => confirmResetAll(settings, secrets, resetRow.get_root()));
    group.add(resetRow);
    return group;
}

export function buildBehaviorPage(settings, cleanups, secrets) {
    const page = new Adw.PreferencesPage();
    for (const group of [
        refreshGroup(settings),
        notifyGroup(settings, cleanups),
        updateGroup(settings),
        statusGroup(settings),
        resetGroup(settings, secrets),
    ])
        page.add(group);
    return page;
}
