import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {vformat} from '../lib/format.js';
import {parseExtraHeaders, validateMapping, authHeaderOf, urlProblem, urlHasQuery, isHeaderName} from '../lib/vendors/custom/mapping.js';
import {switchRow, entryRow, validatedEntryRow, onSetting} from './widgets.js';
import {passwordRow} from './secret-rows.js';
import {jsonEditor} from './json-editor.js';

// Saved by its apply button: a fetch follows every saved value with the key
// attached, so a half-typed URL must never be one.
function urlRow(settings, cleanups) {
    const row = validatedEntryRow(settings, 'custom-url', _('URL'), text =>
        (text === '' || urlProblem(text, settings.get_boolean('custom-allow-http')) === null
            ? []
            : [_('Not a usable URL: it must be absolute, https:// (or http:// with "Allow plain HTTP" on) and carry no user name or password.')]),
    cleanups);
    onSetting(settings, 'custom-allow-http', () => row.emit('changed'), cleanups);
    return row;
}

// Shown while the URL typed in `row` has a query, which may carry a token.
function queryWarning(row) {
    const label = new Gtk.Label({
        label: _('The URL is stored as plain text in dconf. If the service accepts it, send the token in a header instead.'),
        wrap: true,
        xalign: 0,
        margin_top: 6,
        css_classes: ['warning', 'caption'],
    });
    const update = () => {
        label.visible = urlHasQuery(row.text);
    };
    row.connect('changed', update);
    update();
    return label;
}

function providerGroup(settings, cleanups) {
    const group = new Adw.PreferencesGroup({
        title: _('Custom provider'),
        description: _('Any HTTPS endpoint that answers a GET with JSON, mapped to usage rows by JSON Pointer. See the README for an example.'),
    });
    group.add(switchRow(settings, 'custom-enabled', _('Enabled')));
    group.add(entryRow(settings, 'custom-name', _('Name')));
    const url = urlRow(settings, cleanups);
    group.add(url);
    group.add(switchRow(settings, 'custom-allow-http', _('Allow plain HTTP'),
        _('The key and the answer travel unencrypted. Only for a service on this computer or a network you trust.')));
    group.add(queryWarning(url));
    return group;
}

export function buildCustomPage(settings, cleanups, secrets) {
    const page = new Adw.PreferencesPage();
    page.add(providerGroup(settings, cleanups));

    const auth = new Adw.PreferencesGroup({
        title: _('Authentication'),
        description: _('Without a key no auth header is sent. An empty scheme sends the key bare.'),
    });
    auth.add(entryRow(settings, 'custom-api-key-env', _('API key env var (optional)')));
    auth.add(passwordRow(secrets, 'custom-api-key', _('API key (inline)'), cleanups));
    auth.add(validatedEntryRow(settings, 'custom-auth-header', _('Auth header'), text =>
        (text === '' || isHeaderName(text) ? [] : [_('Not a valid HTTP header name.')]), cleanups));
    auth.add(validatedEntryRow(settings, 'custom-auth-scheme', _('Auth scheme'), () => [], cleanups));
    page.add(auth);

    const headers = new Adw.PreferencesGroup({
        title: _('Extra headers'),
        description: _('A JSON object of header names to string values; it must not repeat the auth header.'),
    });
    headers.add(jsonEditor(settings, 'custom-extra-headers', text => {
        const authHeader = authHeaderOf(settings.get_string('custom-auth-header'));
        return parseExtraHeaders(text, authHeader) === null
            ? [_('Not a JSON object of string header values, or it repeats the auth header.')]
            : [];
    }, cleanups, secrets));
    page.add(headers);

    const mapping = new Adw.PreferencesGroup({
        title: _('Mapping'),
        description: _('Metrics (used + limit, or percent) and texts, each read from the response by JSON Pointer; an optional currency (e.g. "USD") shows used + limit or a text as money, and an optional scale (e.g. 0.01) multiplies the numbers shown. Saved when the editor loses focus and the mapping is valid.'),
    });
    mapping.add(jsonEditor(settings, 'custom-mapping', text => {
        let obj;
        try {
            obj = JSON.parse(text);
        } catch (e) {
            return [vformat(_('Not valid JSON: %s'), e.message)];
        }
        return validateMapping(obj);
    }, cleanups));
    page.add(mapping);
    return page;
}
