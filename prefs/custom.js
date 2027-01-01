import Adw from 'gi://Adw';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {vformat} from '../lib/format.js';
import {parseExtraHeaders, validateMapping, authHeaderOf, urlProblem, isHeaderName} from '../lib/vendors/custom/mapping.js';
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

export function buildCustomPage(settings, cleanups, secrets) {
    const page = new Adw.PreferencesPage();

    const group = new Adw.PreferencesGroup({
        title: _('Custom provider'),
        description: _('Any HTTPS endpoint that answers a GET with JSON, mapped to usage rows by JSON Pointer. See the README for an example.'),
    });
    group.add(switchRow(settings, 'custom-enabled', _('Enabled')));
    group.add(entryRow(settings, 'custom-name', _('Name')));
    group.add(urlRow(settings, cleanups));
    group.add(switchRow(settings, 'custom-allow-http', _('Allow plain HTTP')));
    page.add(group);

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
