// The keyring's secrets in memory, laid over the settings that list them.
// Pure: the settings object and the keyring (lib/secret-store.js) are injected.
import {warnOnFailure} from './log.js';
import {secretSettings, lockedSecrets, envKeyOf, migrateSecrets, KEYRING_SECRETS} from './secrets.js';
import {vendorOf} from './vendors.js';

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
        // Counts the reads, so an older one landing late never replaces a newer one.
        this._reads = 0;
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

    // Reads every secret `keyring-secrets` lists. A listed one the keyring
    // no longer has reads as unset (the vendor's own "no API key"); one it
    // cannot answer for now (locked, not answering) keeps the value already
    // read, and is left unsettled.
    async load() {
        if (this._destroyed)
            return;
        const read = ++this._reads;
        const names = this._store ? this._settings.get_strv(KEYRING_SECRETS) : [];
        const results = await Promise.all(names.map(async key => [key, await this._store.lookup(key)]));
        if (this._destroyed || read !== this._reads)
            return;
        const values = new Map();
        const locked = new Set();
        const unsettled = new Set();
        for (const [key, r] of results) {
            if (r.state === 'ok') {
                values.set(key, r.value);
            } else if (r.state !== 'missing') {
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
        this._onRead();
    }

    destroy() {
        this._destroyed = true;
        this._store?.destroy();
        this._values.clear();
        this._locked.clear();
        this._unsettled.clear();
        this._settings = null;
    }
}
