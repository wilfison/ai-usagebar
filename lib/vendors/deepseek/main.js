import {vendorFetch, httpGet, runFetch} from '../fetch-common.js';
import {parseBalance, snapshotToCacheJson, parseCacheJson} from './parser.js';
import {keyTarget} from '../parse-common.js';

export const BASE_URL = 'https://api.deepseek.com';
export const BALANCE_URL = `${BASE_URL}/user/balance`;

function doFetch(deps) {
    const {cache, apiKey} = deps;
    const endpoints = deps.endpoints ?? {balance: BALANCE_URL};
    const target = keyTarget(endpoints.balance, apiKey);
    return runFetch({
        cache,
        now: deps.now,
        cacheTtlMs: deps.cacheTtlMs,
        target,
        parseCached: bytes => parseCacheJson(bytes, target),
        request: () => httpGet(deps, endpoints.balance, {Authorization: `Bearer ${apiKey}`, Accept: 'application/json'}),
        parse: res => parseBalance(res.bodyBytes),
        toCache: snap => snapshotToCacheJson(snap, target),
        httpErrorMessage: status => `balance request failed (HTTP ${status})`,
    });
}

export const fetchSnapshot = vendorFetch('deepseek', deps => [deps.apiKey], doFetch);
