// The recent models, from the management key's `/activity`.
import {sanitizeUntrusted} from '../../format.js';
import {SchemaError, isObject, isFiniteNumber, decodeJson} from '../parse-common.js';

// `/activity`: one item per day and model. Items of the wrong shape are skipped.
export function parseActivity(bytesOrText) {
    const obj = decodeJson(bytesOrText, 'openrouter activity');
    if (!isObject(obj) || !Array.isArray(obj.data))
        throw new SchemaError('openrouter activity: missing data list');
    return obj.data
        .filter(i => isObject(i) && typeof i.model === 'string' && i.model !== '')
        .map(i => ({
            date: typeof i.date === 'string' ? i.date : null,
            model: i.model,
            usage: isFiniteNumber(i.usage) ? i.usage : 0,
            requests: Number.isInteger(i.requests) && i.requests > 0 ? i.requests : 0,
        }));
}

const MAX_MODEL_CHARS = 18;
const RECENT_MODELS = 2;

// "anthropic/claude-sonnet-4.5-preview" → "claude-sonnet-4.5": the vendor
// prefix and a decorative suffix go, then trailing segments until it fits.
export function shortenModelId(id) {
    let name = id.split('/').at(-1);
    for (const suffix of ['-instruct', '-preview', '-chat']) {
        if (name.endsWith(suffix))
            name = name.slice(0, -suffix.length);
    }
    while (name.length > MAX_MODEL_CHARS && name.includes('-'))
        name = name.slice(0, name.lastIndexOf('-'));
    return name;
}

// Newest first (a stable sort, so undated items keep the API's order after
// the dated ones), summed per model, the first two kept.
export function recentModels(items) {
    const sorted = items.map((item, i) => ({item, i})).sort((a, b) => {
        const da = a.item.date, db = b.item.date;
        if (da !== db) {
            if (da === null)
                return 1;
            if (db === null)
                return -1;
            return da < db ? 1 : -1;
        }
        return a.i - b.i;
    });
    const byModel = new Map();
    for (const {item} of sorted) {
        const m = byModel.get(item.model) ?? {model: item.model, costUsd: 0, requests: 0};
        m.costUsd += item.usage;
        m.requests += item.requests;
        byModel.set(item.model, m);
    }
    return [...byModel.values()].slice(0, RECENT_MODELS)
        .map(m => ({name: sanitizeUntrusted(shortenModelId(m.model), 64), costUsd: m.costUsd, requests: m.requests}));
}
