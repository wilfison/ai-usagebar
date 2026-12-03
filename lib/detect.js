// Turn on, once, the vendors whose credentials are already on this machine.
// A port of upstream src/detect.rs (`plan`, `has_local_credentials`). Each
// vendor gets one chance: the ids already considered live in
// `detected-vendors`, so a vendor the user turned off never comes back, and
// one an upgrade adds is still considered. Pure: probes are injected.
import {VENDOR_IDS} from './vendors.js';

// The custom provider has no default credential to look for.
export const DETECTABLE = Object.freeze(VENDOR_IDS.filter(id => id !== 'custom'));

// The vendors to probe: detectable, not yet considered, and off.
export function candidates({known, enabled}) {
    const seen = new Set(known);
    const on = new Set(enabled);
    return DETECTABLE.filter(id => !seen.has(id) && !on.has(id));
}

// `present` holds the candidates found with a credential. Never turns a
// vendor off; `known` becomes the union in VENDOR_IDS order.
export function plan({known, enabled, present}) {
    const has = new Set(present);
    const enable = candidates({known, enabled}).filter(id => has.has(id));
    const all = new Set([...known, ...DETECTABLE]);
    return {enable, known: VENDOR_IDS.filter(id => all.has(id))};
}

// The enabled vendor ids of a readConfig() result.
export function enabledIds(config) {
    return VENDOR_IDS.filter(id => config.vendors[id]?.enabled);
}

// Whether a vendor has a local credential: its credentials file
// (`files[id]`, the resolved path) is readable (`readable(path)`, async), or
// its env var or inline key is non-empty. No network, no token refresh, no
// cache. A failing probe counts as absent.
export async function hasLocalCredentials(id, config, {getenv, readable, files = {}}) {
    try {
        if (id in files)
            return await readable(files[id]) === true;
        const cfg = config.vendors[id];
        if (!cfg)
            return false;
        const fromEnv = cfg.apiKeyEnv ? getenv(cfg.apiKeyEnv) : null;
        return Boolean(fromEnv?.trim()) || Boolean(cfg.apiKey?.trim());
    } catch (_) {
        return false;
    }
}

// One detection pass: probe the candidates and plan. Returns the plan.
export async function detect({known, config, getenv, readable, files = {}}) {
    const enabled = enabledIds(config);
    const probes = candidates({known, enabled});
    const found = await Promise.all(probes.map(id => hasLocalCredentials(id, config, {getenv, readable, files})));
    return plan({known, enabled, present: probes.filter((_, i) => found[i])});
}
