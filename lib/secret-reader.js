// The keyring's secrets in memory, laid over the settings that list them.
// Pure: the settings object and the keyring (lib/secret-store.js) are injected.
import {warnOnFailure} from './log.js';
import {secretKeys, secretSettings, lockedSecrets, migrateSecrets, KEYRING_SECRETS} from './secrets.js';
import {envKeyOf, vendorOf} from './vendors.js';

export class SecretReader {
    // `store` is null without a keyring; `onRead()` runs as soon as a read is
    // in place, before load() resolves.
    constructor({settings, store, getenv, onRead}) {
        this._settings = settings;
        this._store = store;
        this._getenv = getenv;
        this._onRead = onRead;
        this._values = new Map();
        this._locked = new Set();
        // Secrets the last read could not settle (locked, or the keyring not
        // answering).
        this._unsettled = new Set();
        this._missing = new Set();  // listed, and the keyring said it has none
        // Counts the reads, so an older one landing late never replaces a newer one.
        this._reads = 0;
        this._reading = 0;          // reads in flight
        this._taken = new Map();    // secret key -> its value at the last takeChanged()
        // Until loadFirst() is done, a change is only noted for it to read again.
        this._starting = true;
        this._moved = false;
        this._destroyed = false;
    }

    // Moves plain-text secrets into the keyring, then reads it until no secret
    // changed meanwhile, so what follows uses the newest. Never rejects.
    async loadFirst() {
        if (this._store)
            await migrateSecrets(this._settings, this._store).catch(warnOnFailure('keyring migration'));
        try {
            do {
                this._moved = false;
                await this.load();
            } while (this._moved);
        } catch (e) {
            warnOnFailure('keyring read')(e);
        }
        this._starting = false;
        this.takeChanged();
    }

    // The secrets whose value is not the one of the last call, wherever it is
    // kept: one write makes up to three signals, and a move into the keyring
    // changes nothing. None before loadFirst() is done, nor during a read,
    // whose caller asks once it lands: a key may have left the settings while
    // its keyring copy is still to be read.
    takeChanged() {
        if (this._destroyed || this._starting || this._reading > 0)
            return [];
        const view = this.view();
        // A locked secret (null) is not a missing one: their cards differ.
        const valueOf = key => view.get_string(key) || (this._locked.has(key) ? null : '');
        const values = new Map(secretKeys().map(key => [key, valueOf(key)]));
        const changed = [...values.keys()].filter(key => values.get(key) !== this._taken.get(key));
        this._taken = values;
        return changed;
    }

    // A secret changed. Answers whether it was read again here; before
    // loadFirst() is done, that one does it.
    async reload() {
        this._moved = true;
        if (this._starting)
            return false;
        await this.load();
        return true;
    }

    // Whether the last read left something to ask again.
    get isUnsettled() {
        return this._unsettled.size > 0;
    }

    // A locked keyring may have been unlocked since, or one not answering may be up.
    async settle() {
        if (this.isUnsettled)
            await this.load();
    }

    // The settings with the keyring's values laid over the secret keys.
    view() {
        return secretSettings(this._settings, this._values);
    }

    // Whether a secret this vendor reads is locked in the keyring, with no
    // environment variable set in its place.
    isLockedFor(id) {
        const schema = this._settings.settings_schema;
        const envValue = key => {
            const envKey = envKeyOf(key);
            const name = schema.has_key(envKey) ? this._settings.get_string(envKey) : '';
            return name ? this._getenv(name) : null;
        };
        return lockedSecrets(vendorOf(id)?.secrets ?? [], this._locked, envValue).length > 0;
    }

    // Whether `keyring-secrets` lists this secret and its value is not known:
    // locked, or the keyring did not answer.
    isUnread(key) {
        return this._settings.get_strv(KEYRING_SECRETS).includes(key) && !this._values.has(key) && !this._missing.has(key);
    }

    // Reads every secret `keyring-secrets` lists. A listed one the keyring
    // no longer has reads as unset (the vendor's own "no API key"); one it
    // cannot answer for now (locked, not answering) keeps the value already
    // read, and is left unsettled.
    async load() {
        if (this._destroyed)
            return;
        const read = ++this._reads;
        const names = this._store ? this._settings.get_strv(KEYRING_SECRETS) : [];
        this._reading++;
        let results;
        try {
            results = await Promise.all(names.map(async key => [key, await this._store.lookup(key)]));
        } finally {
            this._reading--;
        }
        if (this._destroyed || read !== this._reads)
            return;
        const values = new Map();
        const locked = new Set();
        const unsettled = new Set();
        const missing = new Set();
        for (const [key, r] of results) {
            if (r.state === 'ok') {
                values.set(key, r.value);
            } else if (r.state === 'missing') {
                missing.add(key);
            } else {
                unsettled.add(key);
                if (this._values.has(key))
                    values.set(key, this._values.get(key));
                else if (r.state === 'locked')
                    locked.add(key);
            }
        }
        this._values = values;
        this._locked = locked;
        this._unsettled = unsettled;
        this._missing = missing;
        this._onRead();
    }

    destroy() {
        this._destroyed = true;
        this._store?.destroy();
        this._values.clear();
        this._taken.clear();
        this._locked.clear();
        this._unsettled.clear();
        this._missing.clear();
        this._settings = null;
    }
}
