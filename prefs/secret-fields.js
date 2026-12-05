import GLib from 'gi://GLib';

import {SecretStore, KeyringState} from '../lib/secret-store.js';
import {KEYRING_SECRETS, KEYRING_REVISION} from '../lib/secrets.js';

const WRITE_DELAY_MS = 800;

// Where the preferences window reads and writes the secret settings: the
// keyring when there is one (GSettings then keeps only the names, in
// `keyring-secrets`), else GSettings itself, in plain text. One per window.
// Every keyring write bumps `keyring-revision`, so the running extension
// reads the secrets again.
export class SecretFields {
    constructor(settings) {
        this._settings = settings;
        this._store = new SecretStore();
        this._pending = new Map();   // key -> {id, value}
        this._state = this._store.status();
    }

    // 'ok', 'locked' or 'unavailable', read once per window.
    state() {
        return this._state;
    }

    // The current value: a non-empty setting (plain text, the newer write),
    // else the keyring's for a listed key; null when the keyring is locked.
    async read(key) {
        const own = this._settings.get_string(key);
        if (own !== '' || !this._listed().has(key))
            return own;
        const r = await this._store.lookup(key);
        if (r.state === KeyringState.LOCKED)
            return null;
        return r.state === KeyringState.OK ? r.value : '';
    }

    // Writes `value` after a pause in typing; a later call for the same key
    // replaces it. `onWritten(where)` gets write()'s answer.
    schedule(key, value, onWritten = () => {}) {
        this._cancel(key);
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WRITE_DELAY_MS, () => {
            this._pending.delete(key);
            this.write(key, value).then(onWritten).catch(e => console.warn(`ai-usagebar: saving ${key} failed: ${e.message}`));
            return GLib.SOURCE_REMOVE;
        });
        this._pending.set(key, {id, value});
    }

    hasPending() {
        return this._pending.size > 0;
    }

    // Writes every scheduled value now.
    flush() {
        const writes = [...this._pending].map(([key, {value}]) => {
            this._cancel(key);
            return this.write(key, value);
        });
        return Promise.allSettled(writes);
    }

    // Answers where the value went: 'keyring', 'plain', or 'locked' (nothing
    // written). An empty value removes the secret from both places.
    async write(key, value) {
        const state = await this._state;
        if (state === KeyringState.LOCKED)
            return 'locked';
        const listed = this._listed();
        if (state === KeyringState.OK && (value === '' ? await this._store.clear(key) : await this._store.store(key, value))) {
            if (value === '')
                listed.delete(key);
            else
                listed.add(key);
            this._settings.set_strv(KEYRING_SECRETS, [...listed]);
            if (this._settings.get_string(key) !== '')
                this._settings.reset(key);
            this._bump();
            return 'keyring';
        }
        this._settings.set_string(key, value);
        return 'plain';
    }

    // "Reset all settings": the keyring copies go too.
    async clearAll() {
        const state = await this._state;
        if (state !== KeyringState.OK)
            return;
        for (const key of this._listed())
            await this._store.clear(key);
    }

    destroy() {
        for (const key of [...this._pending.keys()])
            this._cancel(key);
        this._store.destroy();
    }

    _listed() {
        return new Set(this._settings.get_strv(KEYRING_SECRETS));
    }

    _bump() {
        this._settings.set_uint(KEYRING_REVISION, this._settings.get_uint(KEYRING_REVISION) + 1);
    }

    _cancel(key) {
        const p = this._pending.get(key);
        if (p) {
            GLib.Source.remove(p.id);
            this._pending.delete(key);
        }
    }
}
