import {META as anthropic} from './vendors/anthropic/meta.js';
import {META as openai} from './vendors/openai/meta.js';
import {META as zai} from './vendors/zai/meta.js';
import {META as openrouter} from './vendors/openrouter/meta.js';
import {META as deepseek} from './vendors/deepseek/meta.js';
import {META as kimi} from './vendors/kimi/meta.js';
import {META as ollama} from './vendors/ollama/meta.js';
import {META as custom} from './vendors/custom/meta.js';
import {META as moonshot} from './vendors/moonshot/meta.js';
import {META as minimax} from './vendors/minimax/meta.js';
import {META as mistral} from './vendors/mistral/meta.js';
import {META as grok} from './vendors/grok/meta.js';

// Every vendor, in the gschema enum order (append new ones last). Each is
// its pure descriptor (lib/vendors/<id>/meta.js): `label`; `named` reads the
// name the user gave a vendor, which then labels it; `genericIcon` marks a
// vendor with no mark of its own under icons/; `brandColor` is the `#rrggbb`
// that mark is tinted with, left out when it is black or white by design;
// `dashboardUrl` is the page of the vendor with the account's usage, or `{global,
// cn}` for one with regions, left out when it has none;
// `detectable` lists what auto-enable takes for its credential, `'key'` (an API
// key or its variable) and `'login'` (the file of a CLI's login), if anything;
// `config(reader)` builds its `readConfig().vendors` entry;
// `prefs(_)` its preferences groups, when the page is not built by hand;
// `secrets` the string keys it reads that hold a secret, kept in the keyring
// (lib/secrets.js); `refetchOn` the keys whose change makes the shown reading
// wrong, so the vendor is fetched at once instead of at the next poll (its
// secrets and their environment variables need no listing).
export const VENDORS = Object.freeze([
    anthropic,
    openai,
    zai,
    openrouter,
    deepseek,
    kimi,
    ollama,
    custom,
    moonshot,
    minimax,
    mistral,
    grok,
]);

export const VENDOR_IDS = Object.freeze(VENDORS.map(v => v.id));
export const VENDOR_LABELS = Object.freeze(VENDORS.map(v => v.label));

export function isVendorId(s) {
    return VENDOR_IDS.includes(s);
}

export function vendorOf(id) {
    return VENDORS.find(v => v.id === id) ?? null;
}

// The setting naming a secret's environment variable, when it has one
// (`zai-api-key` -> `zai-api-key-env`).
export function envKeyOf(key) {
    return `${key}-env`;
}

// The vendors a change to one of `keys` asks to fetch again: a secret, the
// name of its environment variable, or a key of `refetchOn`.
export function refetchVendors(keys) {
    const asksFor = ({secrets = [], refetchOn = []}) => [...secrets, ...secrets.map(envKeyOf), ...refetchOn];
    return VENDORS.filter(v => asksFor(v).some(k => keys.includes(k))).map(v => v.id);
}

export const GENERIC_ICON = 'ai-symbolic';

// The symbolic icon name of a vendor's mark (icons/<name>.svg).
export function vendorIconName(id) {
    const v = vendorOf(id);
    return v && !v.genericIcon ? `${id}-symbolic` : GENERIC_ICON;
}

// The colour a vendor's mark is drawn in, or null for the text colour.
export function vendorBrandColor(id) {
    return vendorOf(id)?.brandColor ?? null;
}

// The vendor's page with the account's usage, of the configured region, or null.
export function vendorDashboardUrl(id, config) {
    const url = vendorOf(id)?.dashboardUrl ?? null;
    if (url === null || typeof url === 'string')
        return url;
    const region = config?.vendors?.[id]?.region;
    return Object.hasOwn(url, region) ? url[region] : url.global;
}

// A vendor the user named is labelled by that name.
export function vendorLabel(id, config = null) {
    const v = vendorOf(id);
    return v?.named?.(config) || (v?.label ?? id);
}

// The names users gave their vendors: a change to one relabels its badges.
export function configuredNames(config) {
    return VENDORS.filter(v => v.named).map(v => v.named(config) ?? '');
}
