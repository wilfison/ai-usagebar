import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {schemaRange, schemaChoices} from '../lib/prefs-pages.js';

// User-facing strings are wrapped in `_()` inside the builders of prefs/, never
// at module top level: the gettext domain is not yet bound when the module is
// first evaluated.

// Only a GSettings handler outlives the window (the settings object is the
// extension's), so each one goes through onSetting, whose disconnect the
// window runs on close-request. Signals on widgets die with them.
export function onSetting(settings, key, fn, cleanups) {
    const id = settings.connect(`changed::${key}`, fn);
    cleanups.push(() => settings.disconnect(id));
}

export function switchRow(settings, key, title, subtitle = null) {
    const row = new Adw.SwitchRow(subtitle ? {title, subtitle} : {title});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

export function entryRow(settings, key, title) {
    const row = new Adw.EntryRow({title});
    settings.bind(key, row, 'text', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

// An entry saved through its apply button, and only when `validate(text, _)`
// finds no problem; the problems mark the row and fill its tooltip.
export function validatedEntryRow(settings, key, title, validate, cleanups) {
    const row = new Adw.EntryRow({title, show_apply_button: true, text: settings.get_string(key)});
    const check = () => {
        const problems = validate(row.text.trim(), _);
        row.tooltip_text = problems.length > 0 ? problems.join('\n') : null;
        if (problems.length > 0)
            row.add_css_class('error');
        else
            row.remove_css_class('error');
        return problems;
    };
    row.connect('changed', check);
    row.connect('apply', () => {
        const text = row.text.trim();
        if (check().length === 0 && settings.get_string(key) !== text)
            settings.set_string(key, text);
    });
    onSetting(settings, key, () => {
        if (row.text.trim() !== settings.get_string(key))
            row.text = settings.get_string(key);
    }, cleanups);
    check();
    return row;
}

function spinWidget({title, subtitle, lower, upper, step, page}) {
    return new Adw.SpinRow({
        title,
        ...subtitle ? {subtitle} : {},
        adjustment: new Gtk.Adjustment({lower, upper, step_increment: step, page_increment: page}),
        digits: 0,
    });
}

// An integer key bound straight to a spin row.
// The bounds come from the key's schema range.
export function boundSpinRow(settings, key, opts) {
    const row = spinWidget({...schemaRange(settings.settings_schema, key), ...opts});
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

// A combo over `labels`, kept in step with a key through `read()` (the
// stored index, -1 when unknown) and `write(index)`.
export function comboRow(settings, key, {title, subtitle, labels, read, write}, cleanups) {
    const model = new Gtk.StringList();
    for (const label of labels)
        model.append(label);
    const row = new Adw.ComboRow({title, ...subtitle ? {subtitle} : {}, model});
    row.selected = Math.max(0, read());
    row.connect('notify::selected', () => {
        // No selection (Gtk.INVALID_LIST_POSITION) writes nothing.
        if (row.selected < labels.length && read() !== row.selected)
            write(row.selected);
    });
    onSetting(settings, key, () => {
        const i = read();
        if (i >= 0 && row.selected !== i)
            row.selected = i;
    }, cleanups);
    return row;
}

// A combo over the choices the schema gives `key`, each labelled by its value.
export function choiceRow(settings, key, {title, subtitle, labels}, cleanups) {
    const choices = schemaChoices(settings.settings_schema, key);
    return comboRow(settings, key, {
        title,
        subtitle,
        labels: choices.map(c => labels[c] ?? c),
        read: () => choices.indexOf(settings.get_string(key)),
        write: i => settings.set_string(key, choices[i]),
    }, cleanups);
}

export function resetButton() {
    return new Gtk.Button({
        icon_name: 'edit-clear-symbolic',
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
        tooltip_text: _('Reset to default'),
    });
}
