import {vendorFetch, httpGet, runFetch} from '../fetch-common.js';
import {parseRemains, snapshotToCacheJson, parseCacheJson, remainsUrl, targetKey, envelopeStatus, isAuthFailure} from './parser.js';

const AUTH_MESSAGE = 'MiniMax authentication failed';
const errorMessage = status => (status === 401 || status === 403 ? AUTH_MESSAGE : `MiniMax API returned HTTP ${status}`);

function doFetch(deps) {
    const {cache, apiKey} = deps;
    const url = deps.endpoints?.remains ?? remainsUrl(deps.region);
    const target = targetKey(url, apiKey);
    return runFetch({
        cache,
        now: deps.now,
        cacheTtlMs: deps.cacheTtlMs,
        target,
        parseCached: bytes => parseCacheJson(bytes, target),
        // A rejected key arrives as HTTP 200; it is reported as the 401 it is.
        request: async () => {
            const res = await httpGet(deps, url, {Authorization: `Bearer ${apiKey}`, Accept: 'application/json'});
            if (!res.error && res.status === 200 && isAuthFailure(envelopeStatus(res.bodyBytes)))
                return {...res, status: 401};
            return res;
        },
        parse: res => parseRemains(res.bodyBytes),
        toCache: snap => snapshotToCacheJson(snap, target),
        httpErrorMessage: errorMessage,
        // Upstream and proxy bodies can carry credentials: never stored.
        httpErrorBody: res => errorMessage(res.status),
    });
}

export const fetchSnapshot = vendorFetch('minimax', deps => [deps.apiKey], doFetch);
