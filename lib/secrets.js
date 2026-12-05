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
