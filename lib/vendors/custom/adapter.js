import {resolveOptionalKey} from '../../config-resolve.js';
import {INVALID_MAPPING} from '../../fetch-error.js';
import {vendorAdapter, envOf} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import * as readings from './readings.js';
import {requestHeaders, requestKey} from './mapping.js';
import {buildSection} from './section.js';

// A header value that may be a credential: long enough, with a digit. Short
// or wordy values ("2", "application/json") would only mangle error text,
// as redaction replaces every match.
export function looksLikeToken(value) {
    return value.length >= 12 && /\d/u.test(value);
}

// No key is fine here: the endpoint may need none.
function fetchCustom(ctx) {
    const cfg = ctx.config.vendors.custom;
    if (cfg.mapping === null || cfg.extraHeaders === null)
        return Promise.resolve({ok: false, kind: 'error', code: INVALID_MAPPING, message: 'custom provider: invalid mapping or extra headers'});
    const apiKey = resolveOptionalKey(cfg.apiKeyEnv, cfg.apiKey, envOf(ctx));
    return fetchSnapshot({
        cache: ctx.cache,
        http: ctx.http,
        url: cfg.url,
        allowHttp: cfg.allowHttp,
        headers: requestHeaders(cfg, apiKey),
        request: requestKey(cfg),
        apiKey,
        // Extra headers may carry tokens: those kept out of the cache and results.
        headerSecrets: Object.values(cfg.extraHeaders).filter(looksLikeToken),
        mapping: cfg.mapping,
        name: cfg.name,
        signal: ctx.signal,
        now: ctx.now,
    });
}

export const customAdapter = vendorAdapter({
    id: 'custom',
    parser: {...parser, ...readings},
    buildSection,
    fetchSnapshot: fetchCustom,
    extra: {
        fakeSnapshot: (pct, now, config) => ({...parser.fakeSnapshot(pct, now), name: config.vendors.custom.name}),
        shortCode: config => readings.shortCode(config.vendors.custom.name),
    },
});
