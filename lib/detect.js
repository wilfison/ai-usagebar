// Turn on, once, the vendors whose credentials are already on this machine.
// A port of upstream src/detect.rs (`plan`, `has_local_credentials`). Each
// vendor gets one chance: the ids already considered live in
// `detected-vendors`, so a vendor the user turned off never comes back, and
// one an upgrade adds is still considered. Pure: getenv is injected.
import {VENDOR_IDS} from './vendors.js';

// The API-key vendors. Anthropic and OpenAI are on by default, so a pass
// could only ever re-enable one the user turned off; the custom provider has
// no default credential to look for.
export const DETECTABLE = Object.freeze(VENDOR_IDS.filter(id => !['anthropic', 'openai', 'custom'].includes(id)));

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

// One detection pass: probe the candidates and plan.
export function detect({known, config, getenv}) {
    const enabled = enabledIds(config);
    const probes = candidates({known, enabled});
    return plan({known, enabled, present: probes.filter(id => hasLocalCredentials(id, config, getenv))});
}
