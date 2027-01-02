import {vendorFetch, httpGet, optionalRequest, runFetch} from '../fetch-common.js';
import {parseCredits, parseKey, combine, snapshotToCacheJson, parseCacheJson, modelsTargetKey} from './parser.js';
import {parseActivity, recentModels} from './activity.js';
import {keyTarget} from '../parse-common.js';

export const BASE_URL = 'https://openrouter.ai/api/v1';

function get(deps, url, key = deps.apiKey) {
    return httpGet(deps, url, {Authorization: `Bearer ${key}`});
}

// `/activity` answers to a management key only: without one it is not even
// requested, and the inference key never goes there. Any failure is an empty
// list, never a failed fetch.
function recentModelsOf(deps, url) {
    if (!deps.managementKey)
        return Promise.resolve([]);
    return optionalRequest(get(deps, url, deps.managementKey), res => recentModels(parseActivity(res.bodyBytes)), []);
}

function doFetch(deps) {
    const endpoints = {credits: `${BASE_URL}/credits`, key: `${BASE_URL}/key`, activity: `${BASE_URL}/activity`, ...deps.endpoints};
    const target = keyTarget(endpoints.credits, deps.apiKey);
    const modelsTarget = modelsTargetKey(deps.managementKey);
    return runFetch(deps, {
        target,
        parseCached: (bytes, opts) => parseCacheJson(bytes, target, modelsTarget, opts),
        request: () => Promise.all([get(deps, endpoints.credits), get(deps, endpoints.key)]),
        extra: () => recentModelsOf(deps, endpoints.activity),
        parse: ([credits, key], models) => combine(parseCredits(credits.bodyBytes), parseKey(key.bodyBytes), models),
        toCache: snap => snapshotToCacheJson(snap, target, modelsTarget),
        httpErrorMessage: status => `request failed (HTTP ${status})`,
    });
}

export const fetchSnapshot = vendorFetch('openrouter', deps => [deps.apiKey, deps.managementKey], doFetch);
