import Gtk from 'gi://Gtk';

import {KeyringState} from '../lib/secret-store.js';
import {onSetting} from './widgets.js';
import {bindSecret, keyringNote} from './secret-rows.js';

function editorWidgets() {
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6});
    const view = new Gtk.TextView({
        monospace: true,
        wrap_mode: Gtk.WrapMode.WORD_CHAR,
        top_margin: 8,
        bottom_margin: 8,
        left_margin: 8,
        right_margin: 8,
    });
    // Problems may quote user text, so they are never parsed as markup.
    const problems = new Gtk.Label({
        use_markup: false,
        wrap: true,
        xalign: 0,
        visible: false,
        css_classes: ['error', 'caption'],
    });
    box.append(new Gtk.ScrolledWindow({
        child: view,
        min_content_height: 140,
        hscrollbar_policy: Gtk.PolicyType.NEVER,
        css_classes: ['card'],
    }));
    box.append(problems);
    return {box, view, problems};
}

// Where the editor's text is kept: `saved()` is the stored text and
// `save(text)` writes it; both keep the editor in step with a change made
// elsewhere, unless it has the focus. Here, the setting itself.
function settingStore(settings, key, view, shown, cleanups) {
    const saved = () => settings.get_string(key);
    view.buffer.text = saved();
    onSetting(settings, key, () => {
        if (!view.has_focus && shown() !== saved())
            view.buffer.text = saved();
    }, cleanups);
    return {saved, save: text => settings.set_string(key, text)};
}

// The same over a secret (prefs/secret-fields.js): read-only until it is
// loaded, or while the keyring is locked, with a note under it when it is
// not kept in the keyring.
function secretStore(secrets, key, {box, view}, {shown, isValid}, cleanups) {
    let lastSaved = '';
    view.editable = false;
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
        if (edited() && text !== lastSaved && isValid(text)) {
            lastSaved = text;
            secrets.schedule(key, text);
        }
    });
    return {
        saved: () => lastSaved,
        save: text => {
            lastSaved = text;
            secrets.save(key, text);
        },
    };
}

// A monospace JSON editor bound to a string key: its text is saved when
// focus leaves and `validate` finds no problem; otherwise the problems
// show below it and the saved value stays. Empty is always valid.
// `secrets` (prefs/secret-fields.js) keeps the text as a secret instead of
// in the setting itself.
export function jsonEditor(settings, key, validate, cleanups, secrets = null) {
    const {box, view, problems} = editorWidgets();
    const shown = () => view.buffer.text.trim();
    const problemsOf = text => (text === '' ? [] : validate(text));
    const isValid = text => problemsOf(text).length === 0;
    const store = secrets
        ? secretStore(secrets, key, {box, view}, {shown, isValid}, cleanups)
        : settingStore(settings, key, view, shown, cleanups);

    const focus = new Gtk.EventControllerFocus();
    focus.connect('leave', () => {
        const text = shown();
        const found = problemsOf(text);
        problems.label = found.join('\n');
        problems.visible = found.length > 0;
        if (found.length === 0 && text !== store.saved())
            store.save(text);
    });
    view.add_controller(focus);
    return box;
}
