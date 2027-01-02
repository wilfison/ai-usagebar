// Turns on the vendors whose credentials are already on this machine. A port of
// upstream src/detect.rs (`plan`, `has_local_credentials`), with a rule of its
// own for a login. A vendor known by its key alone gets one chance: the ids
// already considered live in `detected-vendors`, so a vendor the user turned
// off never comes back, and one an upgrade adds is still considered. One that
// also takes the login of a CLI is looked for at every pass until it is found
// once or its switch is used. Pure: getenv and the file check are injected.
import {VENDORS, VENDOR_IDS} from './vendors.js';

const detectableBy = kind => VENDORS.filter(v => v.detectable && v.detectable.includes(kind)).map(v => v.id);

const BY_KEY = Object.freeze(detectableBy('key'));
const BY_LOGIN = Object.freeze(detectableBy('login'));

// The custom provider has no default credential to look for.
export const DETECTABLE = Object.freeze(VENDOR_IDS.filter(id => BY_KEY.includes(id) || BY_LOGIN.includes(id)));

// The setting that says which revision of these rules ran last, and the current one.
export const DETECT_REVISION_KEY = 'detect-revision';
export const DETECT_REVISION = 1;

// What revision 0 recorded with no say of the user: Z.AI and OpenRouter, then
// on by default, and Kimi, whose login was not looked for.
const LOOKED_AT_AGAIN = Object.freeze(['zai', 'openrouter', 'kimi']);

// `known` for a pass of this revision, after one of `revision`.
export function migrateKnown(known, {revision, touched = []}) {
    if (revision >= DETECT_REVISION)
        return known;
    return known.filter(id => !LOOKED_AT_AGAIN.includes(id) || touched.includes(id));
}

// The vendors to probe: detectable, off, not yet considered and with a switch
// nobody used (`touched` holds the others).
export function candidates({known, enabled, touched = []}) {
    const skip = new Set([...known, ...enabled, ...touched]);
    return DETECTABLE.filter(id => !skip.has(id));
}

// `present` holds the candidates found with a credential. Never turns a
// vendor off; `known` becomes the union in VENDOR_IDS order, where one with a
// login enters only once it is found.
export function plan({known, enabled, touched = [], present}) {
    const has = new Set(present);
    const enable = candidates({known, enabled, touched}).filter(id => has.has(id));
    const oneChance = DETECTABLE.filter(id => !BY_LOGIN.includes(id));
    const all = new Set([...known, ...oneChance, ...enable]);
    return {enable, known: VENDOR_IDS.filter(id => all.has(id))};
}

// The enabled vendor ids of a readConfig() result.
export function enabledIds(config) {
    return VENDOR_IDS.filter(id => config.vendors[id]?.enabled);
}

// Whether an API-key vendor has a local credential: its env var is set and
// non-empty, or its inline key is non-empty. No network, no file, no cache.
export function hasLocalCredentials(id, config, getenv) {
    const cfg = config.vendors[id];
    if (!cfg)
        return false;
    try {
        const fromEnv = cfg.apiKeyEnv ? getenv(cfg.apiKeyEnv) : null;
        return Boolean(fromEnv?.trim()) || Boolean(cfg.apiKey?.trim());
    } catch (_) {
        return false;
    }
}

// One detection pass: probe the candidates and plan. `hasLogin(id)` answers
// whether the vendor's login file is there; it must not reject for one that
// cannot be told. `isUnread(key)` answers whether a secret is kept in the
// keyring but could not be read: a key all the same.
export async function detect({known: recorded, revision, touched = [], config, getenv, hasLogin, isUnread = () => false}) {
    const known = migrateKnown(recorded, {revision, touched});
    const enabled = enabledIds(config);
    const hasKey = id => hasLocalCredentials(id, config, getenv) || isUnread(`${id}-api-key`);
    const isPresent = async id => (BY_KEY.includes(id) && hasKey(id)) ||
        (BY_LOGIN.includes(id) && await hasLogin(id));
    const probes = await Promise.all(candidates({known, enabled, touched}).map(async id => [id, await isPresent(id)]));
    return plan({known, enabled, touched, present: probes.filter(([, found]) => found).map(([id]) => id)});
}
