import {vendorFetch, httpGet, runFetch} from '../fetch-common.js';
import {parseBalance, snapshotToCacheJson, parseCacheJson, regionOf, targetKey} from './parser.js';

export function balanceUrl(region) {
    return `${regionOf(region).base}/v1/users/me/balance`;
}

const errorMessage = status => `Moonshot API returned HTTP ${status}`;

function doFetch(deps) {
    const {cache, apiKey} = deps;
    const {currency} = regionOf(deps.region);
    const url = deps.endpoints?.balance ?? balanceUrl(deps.region);
    const target = targetKey(url, currency, apiKey);
    return runFetch({
        cache,
        now: deps.now,
        cacheTtlMs: deps.cacheTtlMs,
        target,
        parseCached: bytes => parseCacheJson(bytes, target),
        request: () => httpGet(deps, url, {Authorization: `Bearer ${apiKey}`, Accept: 'application/json'}),
        parse: res => parseBalance(res.bodyBytes, currency),
        toCache: snap => snapshotToCacheJson(snap, target),
        httpErrorMessage: errorMessage,
        httpErrorBody: res => errorMessage(res.status),
    });
}

export const fetchSnapshot = vendorFetch('moonshot', deps => [deps.apiKey], doFetch);
