import {vendorFetch, bearerGet, optionalRequest, runFetch} from '../fetch-common.js';
import {BILLING_PERMISSION} from '../fetch-error.js';
import {parseBudget, parseSubscription, codec, BUDGET_URL, SUBSCRIPTION_URL} from './parser.js';
import {keyTarget} from '../parse-common.js';

// A 403 means the key was accepted but may not read billing usage.
export const PERMISSION_MESSAGE = 'Mistral accepted the key but the account may not read billing usage. ' +
    'The organization needs the `see_org_inference_usage` permission; ask an admin to grant it.';

const errorMessage = status => (status === 403 ? PERMISSION_MESSAGE : `Mistral API returned HTTP ${status}`);

function doFetch(deps) {
    const {apiKey} = deps;
    const endpoints = deps.endpoints ?? {budget: BUDGET_URL, subscription: SUBSCRIPTION_URL};
    const get = url => bearerGet(deps, url);
    const target = keyTarget(endpoints.budget, apiKey);
    return runFetch(deps, {
        target,
        codec,
        request: () => get(endpoints.budget),
        // The subscription only names the plan: its failure never costs the budgets.
        extra: () => optionalRequest(get(endpoints.subscription), r => parseSubscription(r.bodyBytes), null),
        parse: (r, subscription) => parseBudget(r.bodyBytes, subscription),
        httpErrorMessage: errorMessage,
        // A 403 body is never shown; no other body either.
        keepErrorBody: false,
        // Recorded as such, so a stale fallback after it explains the permission too.
        classifyStatus: status => (status === 403 ? BILLING_PERMISSION : null),
    });
}

export const fetchSnapshot = vendorFetch('mistral', deps => [deps.apiKey], doFetch);
