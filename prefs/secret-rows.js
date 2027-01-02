import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {KeyringState} from '../lib/secret-store.js';

// What a secret field says about where its value is kept.
export function keyringNote(state) {
    if (state === KeyringState.LOCKED)
        return {icon: 'changes-prevent-symbolic', text: _('Keyring is locked.'), css: 'dim-label'};
    if (state === KeyringState.UNAVAILABLE)
        return {icon: 'dialog-warning-symbolic', text: _('No keyring available: stored as plain text in dconf.'), css: 'warning'};
    return null;
}

// Over every page while the keyring does not keep the keys: locked or missing
// when the window opened, or a key it refused since is in plain text.
export function keyringBanner(secrets) {
    const banner = new Adw.Banner();
    const show = title => {
        banner.title = title ?? '';
        banner.revealed = Boolean(title);
    };
    secrets.onRefused(refused => show(refused ? _('The keyring refused an API key, which is now stored as plain text in dconf.') : null));
    secrets.state().then(state => show({
        [KeyringState.LOCKED]: _('The keyring is locked: API keys cannot be shown or changed. Unlock it and open this window again.'),
        [KeyringState.UNAVAILABLE]: _('No keyring available: API keys are stored as plain text in dconf.'),
    }[state])).catch(e => console.warn(`ai-usagebar: reading the keyring state failed: ${e.message}`));
    return banner;
}

function noteIcon(note) {
    return new Gtk.Image({icon_name: note.icon, tooltip_text: note.text, css_classes: [note.css], valign: Gtk.Align.CENTER});
}

// Loads the secret `key` into a field and keeps the field in step with a
// change made elsewhere (a reset, another window), unless it is `held` or a
// write of it is still waiting. `shown()` and `show(text)` read and set the
// field; `onLoaded(state)` runs once it holds the value. Answers whether an
// edit is the user's: the value is loaded and the text was not set here.
export function bindSecret(secrets, key, {shown, show, onLoaded, held = () => false}, cleanups) {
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
