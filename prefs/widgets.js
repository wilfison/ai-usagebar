import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {rgbToHex} from '../lib/color.js';
import {RowType, schemaRange, schemaChoices} from '../lib/prefs-pages.js';
import {KeyringState} from '../lib/secret-store.js';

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
function validatedEntryRow(settings, key, title, validate, cleanups) {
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

// What a secret field says about where its value is kept.
function keyringNote(state) {
    if (state === KeyringState.LOCKED)
        return {icon: 'changes-prevent-symbolic', text: _('Keyring is locked.'), css: 'dim-label'};
    if (state === KeyringState.UNAVAILABLE)
        return {icon: 'dialog-warning-symbolic', text: _('No keyring available: stored as plain text in dconf.'), css: 'warning'};
    return null;
}

function noteIcon(note) {
    return new Gtk.Image({icon_name: note.icon, tooltip_text: note.text, css_classes: [note.css], valign: Gtk.Align.CENTER});
}

// Loads the secret `key` into a field and keeps the field in step with a
// change made elsewhere (a reset, another window), unless it is `held` or a
// write of it is still waiting. `shown()` and `show(text)` read and set the
// field; `onLoaded(state)` runs once it holds the value. Answers whether an
// edit is the user's: the value is loaded and the text was not set here.
function bindSecret(secrets, key, {shown, show, onLoaded, held = () => false}, cleanups) {
    let loaded = false;
    let syncing = false;
    const set = text => {
        syncing = true;
        show(text);
        syncing = false;
    };
    Promise.all([secrets.state(), secrets.read(key)]).then(([state, value]) => {
        set(value ?? '');
        loaded = true;
        onLoaded(state);
    }).catch(e => console.warn(`ai-usagebar: reading ${key} failed: ${e.message}`));
    secrets.watch(key, () => {
        if (!loaded || held() || secrets.isBusy(key))
            return;
        secrets.read(key).then(value => {
            if (value !== null && value !== shown() && !held() && !secrets.isBusy(key))
                set(value);
        }).catch(() => {});
    }, cleanups);
    return () => loaded && !syncing;
}

// A secret (an inline API key) kept through `secrets` (prefs/secret-fields.js):
// in the keyring when there is one, else in plain text with a warning. A
// locked keyring leaves the field read-only; nothing asks to unlock it.
export function passwordRow(secrets, key, title, cleanups) {
    const row = new Adw.PasswordEntryRow({title, editable: false});
    let noted = false;
    const showNote = state => {
        const note = keyringNote(state);
        if (!note || noted)
            return;
        noted = true;
        row.add_suffix(noteIcon(note));
        row.tooltip_text = note.text;
    };
    const edited = bindSecret(secrets, key, {
        shown: () => row.text,
        show: text => {
            row.text = text;
        },
        onLoaded: state => {
            showNote(state);
            row.editable = state !== KeyringState.LOCKED;
        },
    }, cleanups);
    // A keyring that refused the write leaves the value in plain text: say so.
    row.connect('changed', () => {
        if (edited())
            secrets.schedule(key, row.text, where => where === 'plain' && showNote(KeyringState.UNAVAILABLE));
    });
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

// The rows of a lib/prefs-pages.js spec, built into Adw.PreferencesGroups.
export function specPage(settings, spec, cleanups, secrets) {
    const page = new Adw.PreferencesPage();
    for (const g of spec.groups) {
        const group = new Adw.PreferencesGroup(g.description ? {title: g.title, description: g.description} : {title: g.title});
        for (const r of g.rows)
            group.add(specRow(settings, r, cleanups, secrets));
        page.add(group);
    }
    return page;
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

function specRow(settings, row, cleanups, secrets) {
    switch (row.type) {
    case RowType.SWITCH:
        return switchRow(settings, row.key, row.title);
    case RowType.ENTRY:
        return row.validate
            ? validatedEntryRow(settings, row.key, row.title, row.validate, cleanups)
            : entryRow(settings, row.key, row.title);
    case RowType.PASSWORD:
        return passwordRow(secrets, row.key, row.title, cleanups);
    case RowType.SPIN:
        return boundSpinRow(settings, row.key, row);
    case RowType.COMBO:
        return choiceRow(settings, row.key, row, cleanups);
    }
    throw new Error(`Unknown preferences row type "${row.type}"`);
}

function resetButton() {
    return new Gtk.Button({
        icon_name: 'edit-clear-symbolic',
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
        tooltip_text: _('Reset to default'),
    });
}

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

export function shortcutRow(settings, key, title, cleanups) {
    const row = new Adw.ActionRow({title, activatable: true});
    const label = new Gtk.ShortcutLabel({disabled_text: _('Disabled'), valign: Gtk.Align.CENTER});
    const reset = resetButton();

    const resync = () => {
        label.accelerator = settings.get_strv(key)[0] ?? '';
        reset.sensitive = settings.get_user_value(key) !== null;
    };

    row.connect('activated', () => captureShortcut(settings, key, row.get_root()));
    reset.connect('clicked', () => settings.reset(key));
    onSetting(settings, key, resync, cleanups);

    resync();
    row.add_suffix(label);
    row.add_suffix(reset);
    return row;
}

// Shortcuts the shell already grabs never reach this window, so a
// combination taken by GNOME cannot be recorded here.
function captureShortcut(settings, key, parent) {
    const dialog = new Adw.AlertDialog({
        heading: _('Set shortcut'),
        body: _('Press the new shortcut for opening the popup, or Esc to cancel.'),
    });
    dialog.add_response('cancel', _('Cancel'));
    dialog.add_response('disable', _('Disable'));
    dialog.set_close_response('cancel');
    dialog.connect('response', (_d, response) => {
        if (response === 'disable')
            settings.set_strv(key, []);
    });

    const controller = new Gtk.EventControllerKey({propagation_phase: Gtk.PropagationPhase.CAPTURE});
    controller.connect('key-pressed', (_c, keyval, _keycode, state) => {
        const mask = state & Gtk.accelerator_get_default_mod_mask();
        // A bare or Shift-only key would swallow ordinary typing system-wide;
        // let it through so Esc, Tab and Enter still drive the dialog.
        if ((mask & ~Gdk.ModifierType.SHIFT_MASK) === 0)
            return Gdk.EVENT_PROPAGATE;
        const lower = Gdk.keyval_to_lower(keyval);
        if (!Gtk.accelerator_valid(lower, mask))
            return Gdk.EVENT_STOP;
        settings.set_strv(key, [Gtk.accelerator_name(lower, mask)]);
        dialog.close();
        return Gdk.EVENT_STOP;
    });
    dialog.add_controller(controller);
    dialog.present(parent);
}

// A monospace JSON editor bound to a string key: its text is saved when
// focus leaves and `validate` finds no problem; otherwise the problems
// show below it and the saved value stays. Empty is always valid.
// `secrets` (prefs/secret-fields.js) keeps the text as a secret instead of
// in the setting itself.
export function jsonEditor(settings, key, validate, cleanups, secrets = null) {
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6});
    const view = new Gtk.TextView({
        monospace: true,
        wrap_mode: Gtk.WrapMode.WORD_CHAR,
        top_margin: 8,
        bottom_margin: 8,
        left_margin: 8,
        right_margin: 8,
    });
    if (secrets)
        view.editable = false;
    else
        view.buffer.text = settings.get_string(key);
    const scroller = new Gtk.ScrolledWindow({
        child: view,
        min_content_height: 140,
        hscrollbar_policy: Gtk.PolicyType.NEVER,
        css_classes: ['card'],
    });
    // Problems may quote user text, so they are never parsed as markup.
    const problems = new Gtk.Label({
        use_markup: false,
        wrap: true,
        xalign: 0,
        visible: false,
        css_classes: ['error', 'caption'],
    });
    box.append(scroller);
    box.append(problems);
    const saved = () => (secrets ? lastSaved : settings.get_string(key));
    let lastSaved = '';
    const shown = () => view.buffer.text.trim();
    const problemsOf = text => (text === '' ? [] : validate(text));
    if (secrets) {
        const edited = bindSecret(secrets, key, {
            shown,
            show: text => {
                lastSaved = text;
                view.buffer.text = text;
            },
            onLoaded: state => {
                view.editable = state !== KeyringState.LOCKED;
                const note = keyringNote(state);
                if (note) {
                    box.append(new Gtk.Label({
                        label: note.text, wrap: true, xalign: 0, css_classes: [note.css, 'caption'],
                    }));
                }
            },
            held: () => view.has_focus,
        }, cleanups);
        // Saved while typing too (when valid), so closing the window with
        // the editor focused still saves it.
        view.buffer.connect('changed', () => {
            const text = shown();
            if (edited() && text !== lastSaved && problemsOf(text).length === 0) {
                lastSaved = text;
                secrets.schedule(key, text);
            }
        });
    }

    const focus = new Gtk.EventControllerFocus();
    focus.connect('leave', () => {
        const text = shown();
        const found = problemsOf(text);
        problems.label = found.join('\n');
        problems.visible = found.length > 0;
        if (found.length > 0 || saved() === text)
            return;
        if (secrets) {
            lastSaved = text;
            secrets.save(key, text);
        } else {
            settings.set_string(key, text);
        }
    });
    view.add_controller(focus);

    if (secrets)
        return box;
    onSetting(settings, key, () => {
        if (!view.has_focus && shown() !== settings.get_string(key))
            view.buffer.text = settings.get_string(key);
    }, cleanups);
    return box;
}
