import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import Pango from 'gi://Pango';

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

// The label that says what is wrong with the text of `field`, hidden while
// nothing is. `show(text)` takes '' for no problem; a screen reader reads it
// from the field, which has the focus.
export function problemLabel(field, props = {}) {
    // Problems may quote user text, so they are never parsed as markup.
    const label = new Gtk.Label({
        use_markup: false,
        wrap: true,
        wrap_mode: Pango.WrapMode.WORD_CHAR,
        xalign: 0,
        visible: false,
        css_classes: ['error', 'caption'],
        ...props,
    });
    const show = text => {
        label.label = text;
        label.visible = text !== '';
        if (text === '') {
            field.reset_property(Gtk.AccessibleProperty.DESCRIPTION);
            field.reset_state(Gtk.AccessibleState.INVALID);
        } else {
            field.update_property([Gtk.AccessibleProperty.DESCRIPTION], [text]);
            field.update_state([Gtk.AccessibleState.INVALID], [Gtk.AccessibleInvalidState.TRUE]);
        }
    };
    return {label, show};
}

// Adds to `group` an entry saved through its apply button, and only when
// `validate(text, _)` finds no problem; the problems show in a row under it.
// Answers the entry row.
export function addValidatedEntry(group, settings, key, title, validate, cleanups) {
    const row = new Adw.EntryRow({title, show_apply_button: true, text: settings.get_string(key)});
    const {label, show} = problemLabel(row.get_delegate(), {margin_top: 6, margin_bottom: 6, margin_start: 12, margin_end: 12});
    const problemRow = new Gtk.ListBoxRow({child: label, activatable: false, selectable: false, focusable: false});
    const check = () => {
        const problems = validate(row.text.trim(), _);
        show(problems.join('\n'));
        problemRow.visible = problems.length > 0;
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
    group.add(row);
    group.add(problemRow);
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
