// Builders for the uniform vendor Adapter. Pure: the fetch `ctx` brings `getenv`.
import {resolveApiKey} from '../config-resolve.js';
import {severityFor} from '../severity.js';
import {vendorLabel} from '../vendors.js';
import {errorResult} from './fetch-error.js';
import {renderCtx} from './section-common.js';

// `buildSection(snapshot, meta, ctx)`, `placeholders(snapshot, ctx)` and
// `notifyRows(snapshot, ctx)` take a render context; the adapter fills its
// defaults (renderCtx), so a caller passes only what it has.
// The parser exports `peakUsage`; `severity` defaults to the peak window's (a
// balance vendor exports its own) and `resetCredits` to none.
// `display(snapshot, config)` folds display-only settings (a balance tank)
// into a snapshot after the cache, so changing them needs no fetch.
export function vendorAdapter({id, parser, buildSection, fetchSnapshot, display = s => s, extra = {}}) {
    const {peakUsage} = parser;
    const adapter = {
        id,
        icon: parser.ICON,
        vendorShort: parser.VENDOR_SHORT,
        fetchSnapshot,
        severity: parser.severity ?? (s => severityFor(peakUsage(s).percent ?? 0)),
        peakUsage,
        placeholders: (snapshot, ctx) => parser.placeholders(snapshot, renderCtx(ctx)),
        notifyRows: (snapshot, ctx) => parser.notifyRows(snapshot, renderCtx(ctx)),
        resetCredits: parser.resetCredits ?? (() => []),
        buildSection: (snapshot, meta, ctx) => buildSection(snapshot, meta, renderCtx(ctx)),
        display,
    };
    if (parser.fakeSnapshot)
        adapter.fakeSnapshot = parser.fakeSnapshot;
    return Object.assign(adapter, extra);
}

// The environment reader of a fetch; without one no variable is set.
export function envOf(ctx) {
    return ctx.getenv ?? (() => null);
}

// `prepare(ctx)` derives the vendor's own deps from the config; when it
// throws (no key, no path) the fetch resolves to that error instead.
export function guardedFetch(prepare, fetchSnapshot) {
    return ctx => {
        let deps;
        try {
            deps = prepare(ctx);
        } catch (e) {
            return Promise.resolve(errorResult(e));
        }
        return fetchSnapshot({cache: ctx.cache, http: ctx.http, signal: ctx.signal, now: ctx.now, ...deps});
    };
}

// A vendor keyed by an API key, env var first; `extra(cfg, getenv)` adds
// what else its fetch needs from `config.vendors[vendor]`. Errors name the
// vendor by its display label unless `label` is given.
export function apiKeyFetch({label = null, vendor, fetchSnapshot, extra = () => ({})}) {
    return guardedFetch(ctx => {
        const cfg = ctx.config.vendors[vendor];
        const getenv = envOf(ctx);
        return {apiKey: resolveApiKey(label ?? vendorLabel(vendor), cfg.apiKeyEnv, cfg.apiKey, getenv), ...extra(cfg, getenv)};
    }, fetchSnapshot);
}

// A FetchResult as shown: a successful one passes through the adapter's
// display settings; anything else is returned as is.
export function displayResult(adapter, res, config) {
    if (!res?.ok || typeof adapter.display !== 'function')
        return res;
    return {...res, snapshot: adapter.display(res.snapshot, config)};
}
