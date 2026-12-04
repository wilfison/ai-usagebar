import {vendorFetch, httpGet, optionalRequest, runFetch, BILLING_PERMISSION} from '../fetch-common.js';
import {parseBudget, parseSubscription, snapshotToCacheJson, parseCacheJson, targetKey, BUDGET_URL, SUBSCRIPTION_URL} from './parser.js';

// A 403 means the key was accepted but may not read billing usage.
export const PERMISSION_MESSAGE = 'Mistral accepted the key but the account may not read billing usage. ' +
    'The organization needs the `see_org_inference_usage` permission; ask an admin to grant it.';

const errorMessage = status => (status === 403 ? PERMISSION_MESSAGE : `Mistral API returned HTTP ${status}`);

async function doFetch(deps) {
    const {cache, apiKey} = deps;
    const endpoints = deps.endpoints ?? {budget: BUDGET_URL, subscription: SUBSCRIPTION_URL};
    const get = url => httpGet(deps, url, {Authorization: `Bearer ${apiKey}`, Accept: 'application/json'});
    const target = targetKey(endpoints.budget, apiKey);
    let subscription = null;
    const res = await runFetch({
        cache,
        now: deps.now,
        cacheTtlMs: deps.cacheTtlMs,
        target,
        parseCached: bytes => parseCacheJson(bytes, target),
        // The subscription only names the plan: its failure never costs the budgets.
        request: async () => {
            const [budget, sub] = await Promise.all([get(endpoints.budget), optionalRequest(get(endpoints.subscription), r => parseSubscription(r.bodyBytes), null)]);
            subscription = sub;
            return budget;
        },
        parse: r => parseBudget(r.bodyBytes, subscription),
        toCache: snap => snapshotToCacheJson(snap, target),
        httpErrorMessage: errorMessage,
        // A 403 body is never shown; no other body either.
        httpErrorBody: r => errorMessage(r.status),
    });
    if (!res.ok && res.status === 403)
        return {...res, code: BILLING_PERMISSION};
    // A stale fallback after a 403 explains the permission too.
    if (res.ok && res.lastError?.code === 403)
        return {...res, lastError: {...res.lastError, reason: BILLING_PERMISSION}};
    return res;
}

export const fetchSnapshot = vendorFetch('mistral', deps => [deps.apiKey], doFetch);
