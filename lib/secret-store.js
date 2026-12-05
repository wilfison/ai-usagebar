// The keyring (Secret Service, through libsecret): the only `gi://Secret`
// user, shared by the shell and the prefs process. It never unlocks: a
// locked keyring is reported, not opened, as an unlock is a password dialog
// the user did not ask for. libsecret is imported lazily, so a system
// without its typelib reads as no keyring instead of failing to load.
import Gio from 'gi://Gio';

export const SCHEMA_NAME = 'org.gnome.shell.extensions.ai-usagebar';

export const KeyringState = Object.freeze({
    OK: 'ok',
    LOCKED: 'locked',
    UNAVAILABLE: 'unavailable',
});

let _lib = null;

// libsecret and the item schema, or null without the typelib.
function loadLib() {
    _lib ??= import('gi://Secret').then(({default: Secret}) => {
        Gio._promisify(Secret.Service, 'get', 'get_finish');
        Gio._promisify(Secret.Service.prototype, 'search', 'search_finish');
        Gio._promisify(Secret.Collection, 'for_alias', 'for_alias_finish');
        Gio._promisify(Secret, 'password_store', 'password_store_finish');
        Gio._promisify(Secret, 'password_clear', 'password_clear_finish');
        const schema = new Secret.Schema(SCHEMA_NAME, Secret.SchemaFlags.NONE,
            {key: Secret.SchemaAttributeType.STRING});
        return {Secret, schema};
    }).catch(e => {
        console.warn(`ai-usagebar: no keyring support (libsecret): ${e.message}`);
        return null;
    });
    return _lib;
}

export class SecretStore {
    constructor() {
        this._cancellable = new Gio.Cancellable();
    }

    // 'ok' when the default collection exists and is unlocked.
    async status() {
        return (await this._collection()).state;
    }

    // {state: 'ok', value} | {state: 'missing'} | {state: 'locked'} | {state: 'unavailable'}.
    // The search loads secrets without unlocking, so a locked item never
    // raises a prompt (password_lookup would).
    async lookup(key) {
        const lib = await loadLib();
        const service = lib && await this._service(lib);
        if (!service)
            return {state: KeyringState.UNAVAILABLE};
        try {
            const items = await service.search(lib.schema, {key},
                lib.Secret.SearchFlags.LOAD_SECRETS, this._cancellable);
            if (items.length === 0)
                return {state: 'missing'};
            const item = items[0];
            const value = item.get_locked() ? null : item.get_secret()?.get_text();
            return typeof value === 'string' ? {state: KeyringState.OK, value} : {state: KeyringState.LOCKED};
        } catch (e) {
            this._warn(`lookup ${key}`, e);
            return {state: KeyringState.UNAVAILABLE};
        }
    }

    // Whether `value` is now in the keyring. Only into an unlocked default
    // collection: a missing one would prompt to create a keyring, a locked
    // one to unlock it.
    async store(key, value) {
        const {state, lib} = await this._collection();
        if (state !== KeyringState.OK)
            return false;
        try {
            return await lib.Secret.password_store(lib.schema, {key}, lib.Secret.COLLECTION_DEFAULT,
                `AI Usage Bar: ${key}`, value, this._cancellable);
        } catch (e) {
            this._warn(`store ${key}`, e);
            return false;
        }
    }

    // Whether the keyring no longer holds `key` (true when it never did).
    async clear(key) {
        const {state, lib} = await this._collection();
        if (state !== KeyringState.OK)
            return false;
        try {
            await lib.Secret.password_clear(lib.schema, {key}, this._cancellable);
            return true;
        } catch (e) {
            this._warn(`clear ${key}`, e);
            return false;
        }
    }

    // Also drops the process-wide Secret Service connection libsecret keeps,
    // if one was made.
    destroy() {
        this._cancellable.cancel();
        _lib?.then(lib => lib?.Secret.Service.disconnect()).catch(() => {});
    }

    async _service(lib) {
        try {
            return await lib.Secret.Service.get(lib.Secret.ServiceFlags.NONE, this._cancellable);
        } catch (e) {
            this._warn('service', e);
            return null;
        }
    }

    async _collection() {
        const lib = await loadLib();
        const service = lib && await this._service(lib);
        if (!service)
            return {state: KeyringState.UNAVAILABLE, lib};
        try {
            const c = await lib.Secret.Collection.for_alias(service, lib.Secret.COLLECTION_DEFAULT,
                lib.Secret.CollectionFlags.NONE, this._cancellable);
            if (!c)
                return {state: KeyringState.UNAVAILABLE, lib};
            return {state: c.get_locked() ? KeyringState.LOCKED : KeyringState.OK, lib};
        } catch (e) {
            this._warn('default collection', e);
            return {state: KeyringState.UNAVAILABLE, lib};
        }
    }

    // Never the value: only what failed and why.
    _warn(what, e) {
        if (!this._cancellable.is_cancelled())
            console.warn(`ai-usagebar: keyring ${what}: ${e.message}`);
    }
}
