// Which settings hold a secret (an API key, the custom extra headers) and
// how a value kept in the keyring is read back as if it were the setting.
// Pure: the keyring itself is lib/secret-store.js.
import {VENDORS} from './vendors.js';

// Every secret key, from the vendor descriptors (`META.secrets`).
export function secretKeys() {
    return VENDORS.flatMap(v => v.secrets ?? []);
}

export function isSecretKey(key) {
    return secretKeys().includes(key);
}

// `settings` as readConfig() sees it once the keyring values are in:
// `secrets` maps a secret key to its keyring text. A non-empty value still in
// GSettings wins, as the newer write (the plain-text fallback, or `dconf
// write`); every other key and method goes to the real settings.
export function secretSettings(settings, secrets) {
    return new Proxy(settings, {
        get(target, prop) {
            if (prop === 'get_string') {
                return key => {
                    const own = target.get_string(key);
                    return own === '' && secrets.has(key) ? secrets.get(key) : own;
                };
            }
            const v = target[prop];
            return typeof v === 'function' ? v.bind(target) : v;
        },
    });
}

// The settings that say which secrets are in the keyring, and that the
// preferences changed one.
export const KEYRING_SECRETS = 'keyring-secrets';
export const KEYRING_REVISION = 'keyring-revision';

// The setting naming a secret's environment variable, when it has one
// (`zai-api-key` -> `zai-api-key-env`).
export function envKeyOf(key) {
    return `${key}-env`;
}

// The secrets of `vendorSecrets` that are locked in the keyring with no
// environment variable to stand in; `envValue(key)` reads that variable
// (null when the secret has none, or it is unset).
export function lockedSecrets(vendorSecrets, locked, envValue) {
    return vendorSecrets.filter(k => locked.has(k) && !envValue(k));
}

// The secrets to move into the keyring: every secret key with a non-empty
// value in GSettings, as [key, value]. `read(key)` reads the setting.
export function migrationPlan(read) {
    return secretKeys().map(key => [key, read(key)]).filter(([, value]) => value !== '');
}

// Moves the plain-text secrets into the keyring: each is stored, read back
// and compared, and only then listed in `keyring-secrets` and cleared from
// GSettings. Anything that fails stays where it was, for the next enable().
// Answers the keys moved.
export async function migrateSecrets(settings, store) {
    const plan = migrationPlan(key => settings.get_string(key));
    if (plan.length === 0 || await store.status() !== 'ok')
        return [];
    const moved = [];
    for (const [key, value] of plan) {
        if (!await store.store(key, value))
            continue;
        const back = await store.lookup(key);
        if (back.state === 'ok' && back.value === value)
            moved.push([key, value]);
    }
    // Listed first: the setting is never empty while the keyring copy is unlisted.
    const listed = new Set(settings.get_strv(KEYRING_SECRETS));
    for (const [key] of moved)
        listed.add(key);
    if (moved.length > 0)
        settings.set_strv(KEYRING_SECRETS, [...listed]);
    // A value changed while it was being moved is the newer one: it stays.
    for (const [key, value] of moved) {
        if (settings.get_string(key) === value)
            settings.reset(key);
    }
    return moved.map(([key]) => key);
}
