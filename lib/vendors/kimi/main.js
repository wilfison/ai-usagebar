import {vendorFetch, bearerGet, optionalRequest, runFetch} from '../fetch-common.js';
import {parseUsage, planLabelFromMe, codec} from './parser.js';
import {keyTarget} from '../parse-common.js';

export const USAGES_URL = 'https://api.kimi.com/coding/v1/usages';
export const ME_URL = 'https://api.kimi.com/coding/v1/me';

const errorMessage = status => `Kimi API returned HTTP ${status}`;

function doFetch(deps) {
    const {apiKey} = deps;
    const endpoints = deps.endpoints ?? {usages: USAGES_URL, me: ME_URL};
    const target = keyTarget(endpoints.usages, apiKey);
    const get = url => bearerGet(deps, url);
    let label = null;
    return runFetch(deps, {
        target,
        codec,
        // /me only supplies the tier name; its failure must never cost the quota.
        request: async () => {
            const [res, me] = await Promise.all([get(endpoints.usages), optionalRequest(get(endpoints.me), res => planLabelFromMe(res.bodyBytes), null)]);
            label = me;
            return res;
        },
        parse: res => parseUsage(res.bodyBytes),
        enrich: snapshot => (label === null ? snapshot : {...snapshot, plan: label}),
        // The upstream/proxy body can carry the key or arbitrary markup, so a
        // generic message is stored instead.
        httpErrorMessage: errorMessage,
        keepErrorBody: false,
    });
}

export const fetchSnapshot = vendorFetch('kimi', deps => [deps.apiKey], doFetch);
