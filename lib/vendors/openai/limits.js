// What Codex reports beside its main rate limit: named limits (a reserved
// pool, a model's own allowance) and the models it cannot dispatch to now.
// Either can stop a request while the main windows still read low.
import {sanitizeUntrusted} from '../../format.js';
import {SchemaError, isObject, parseInstant} from '../parse-common.js';

const NAME_MAX = 64;

// OpenAI sends `null` for an empty collection; any other non-collection is a shape change.
export function checkCollection(v, field, isMap) {
    if (v === undefined || v === null)
        return;
    const ok = isMap ? isObject(v) : Array.isArray(v);
    if (!ok)
        throw new SchemaError(`usage response: ${field} is not ${isMap ? 'an object' : 'a list'}`);
}

function nameOf(entry) {
    for (const v of [entry.limit_name, entry.metered_feature]) {
        if (typeof v === 'string' && v.trim() !== '')
            return sanitizeUntrusted(v.trim(), NAME_MAX);
    }
    return null;
}

// `classify(rateLimit)` is the main limit's own reader, so a named 5h window
// is told from a 7d one the same way. An entry with no name or no window, or
// one that reader refuses, is left out: it never costs the main reading.
export function namedLimits(list, classify) {
    const out = [];
    for (const entry of list ?? []) {
        const name = isObject(entry) && isObject(entry.rate_limit) ? nameOf(entry) : null;
        if (name === null)
            continue;
        let windows;
        try {
            windows = classify(entry.rate_limit);
        } catch (e) {
            if (!(e instanceof SchemaError))
                throw e;
            continue;
        }
        if (windows.session || windows.weekly)
            out.push({name, session: windows.session, weekly: windows.weekly});
    }
    return out;
}

// Only `available: false`: a model that does not state it is not unavailable.
export function unavailableModels(map) {
    return Object.entries(map ?? {})
        .filter(([model, usage]) => model.trim() !== '' && isObject(usage) && usage.available === false)
        .map(([model, usage]) => ({model: sanitizeUntrusted(model.trim(), NAME_MAX), availableAt: parseInstant(usage.available_at)}))
        .sort((a, b) => (a.model < b.model ? -1 : Number(a.model > b.model)));
}

// Both, as the snapshot names them, from the usage response `obj`.
export function besideMainLimit(obj, classify) {
    checkCollection(obj.additional_rate_limits, 'additional_rate_limits', false);
    checkCollection(obj.model_usage, 'model_usage', true);
    return {
        additionalLimits: namedLimits(obj.additional_rate_limits, classify),
        unavailableModels: unavailableModels(obj.model_usage),
    };
}

// The highest window of a named limit.
export function limitPeak(limit) {
    return Math.max(0, ...[limit.session, limit.weekly].filter(Boolean).map(w => w.utilizationPct));
}
