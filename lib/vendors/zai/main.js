import {vendorFetch, httpGet, runFetch} from '../fetch-common.js';
import {parseEnvelope, codec} from './parser.js';
import {keyTarget} from '../parse-common.js';

export const QUOTA_URL = 'https://api.z.ai/api/monitor/usage/quota/limit';

function doFetch(deps) {
    const {apiKey} = deps;
    const endpoints = deps.endpoints ?? {quota: QUOTA_URL};
    const tier = deps.configPlanTier ?? null;
    const target = keyTarget(endpoints.quota, apiKey);
    return runFetch(deps, {
        target,
        codec,
        // Quota GET: bare key in Authorization (NO `Bearer`).
        request: () => httpGet(deps, endpoints.quota, {
            Authorization: apiKey,
            'Accept-Language': 'en-US,en',
            'Content-Type': 'application/json',
        }),
        parse: res => parseEnvelope(res.bodyBytes, tier),
        httpErrorMessage: status => `quota request failed (HTTP ${status})`,
    });
}

export const fetchSnapshot = vendorFetch('zai', deps => [deps.apiKey], doFetch);
