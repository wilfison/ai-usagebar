import GLib from 'gi://GLib';

import {SecretStore, KeyringState} from '../lib/secret-store.js';
import {KEYRING_SECRETS, KEYRING_REVISION} from '../lib/secrets.js';
import {onSetting} from './widgets.js';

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
        this._pending = new Map();   // key -> {id, value, onWritten}
        this._inFlight = 0;
        // Writes run one at a time: each edits the shared `keyring-secrets` list.
        this._chain = Promise.resolve();
        this._destroyed = false;
        this._refused = new Set();   // keys a working keyring did not take
        this._onRefused = () => {};
        this._state = this._store.status();
    }

    // 'ok', 'locked' or 'unavailable', read once per window.
    state() {
        return this._state;
    }

    // Whether clearAll() would leave copies in the keyring: it goes by the
    // state the window opened with, and a lock set since stops it too.
    async keepsCopies() {
        return this._listed().size > 0 &&
            (await this._state !== KeyringState.OK || await this._store.status() !== KeyringState.OK);
    }

    // `fn(refused)` runs after a write to a working keyring: whether a key it
    // refused is now in plain text.
    onRefused(fn) {
        this._onRefused = fn;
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
            this._run(key, value, onWritten);
            return GLib.SOURCE_REMOVE;
        });
        this._pending.set(key, {id, value, onWritten});
    }

    // A write is waiting for `key`; with no key, one is waiting or running for any.
    isBusy(key = null) {
        return key === null ? this._pending.size > 0 || this._inFlight > 0 : this._pending.has(key);
    }

    // Starts every scheduled write now, and settles once all writes are done.
    flush() {
        for (const [key, {value, onWritten}] of [...this._pending]) {
            this._cancel(key);
            this._run(key, value, onWritten);
        }
        return this._chain;
    }

    // Queues write() behind the others.
    _run(key, value, onWritten = () => {}) {
        this._inFlight++;
        this._chain = this._chain
            .then(() => this.write(key, value))
            .then(onWritten)
            .catch(e => console.warn(`ai-usagebar: saving ${key} failed: ${e.message}`))
            .finally(() => this._inFlight--);
        return this._chain;
    }

    // Saves now (still queued behind other writes).
    save(key, value) {
        this._cancel(key);
        return this._run(key, value);
    }

    // Answers where the value went: 'keyring', 'plain', or 'skipped' (the
    // keyring is locked, or the window is gone: nothing written). An empty
    // value removes the secret from both places. The list is read after the
    // keyring call, so it reflects every earlier write.
    async write(key, value) {
        const state = await this._state;
        if (state === KeyringState.LOCKED || this._destroyed)
            return 'skipped';
        const kept = state === KeyringState.OK &&
            (value === '' ? await this._store.clear(key) : await this._store.store(key, value));
        // A refusal after the window closed is the cancellation, not a missing
        // keyring: never a reason to fall back to plain text.
        if (this._destroyed)
            return 'skipped';
        if (kept) {
            const listed = this._listed();
            if (value === '')
                listed.delete(key);
            else
                listed.add(key);
            this._settings.set_strv(KEYRING_SECRETS, [...listed]);
            if (this._settings.get_string(key) !== '')
                this._settings.reset(key);
            this._bump();
            this._setRefused(key, false);
            return 'keyring';
        }
        this._settings.set_string(key, value);
        if (state === KeyringState.OK)
            this._setRefused(key, value !== '');
        return 'plain';
    }

    // "Reset all settings": drops pending writes and the keyring copies.
    // Answers the listed keys it could not remove (a locked keyring), which
    // the caller keeps listed so they are not left behind unnamed.
    async clearAll() {
        for (const key of [...this._pending.keys()])
            this._cancel(key);
        await this._chain;
        const listed = [...this._listed()];
        if (await this._state !== KeyringState.OK)
            return listed;
        // The caller resets the plain text copies.
        this._refused.clear();
        this._onRefused(false);
        const left = [];
        for (const key of listed) {
            if (!await this._store.clear(key))
                left.push(key);
        }
        return left;
    }

    // Calls `fn` when `key` may have changed outside its field: the setting
    // itself, the keyring list or revision (a reset, another window).
    watch(key, fn, cleanups) {
        for (const k of [key, KEYRING_SECRETS, KEYRING_REVISION])
            onSetting(this._settings, k, () => fn(), cleanups);
    }

    destroy() {
        this._destroyed = true;
        for (const key of [...this._pending.keys()])
            this._cancel(key);
        this._store.destroy();
    }

    _listed() {
        return new Set(this._settings.get_strv(KEYRING_SECRETS));
    }

    _setRefused(key, refused) {
        if (refused)
            this._refused.add(key);
        else
            this._refused.delete(key);
        this._onRefused(this._refused.size > 0);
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
