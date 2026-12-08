import {vendorFetch, bearerGet, runFetch} from '../fetch-common.js';
import {parseBalance, codec, selectedCurrency, SchemaError} from './parser.js';
import {keyTarget} from '../parse-common.js';

export const BASE_URL = 'https://api.deepseek.com';
export const BALANCE_URL = `${BASE_URL}/user/balance`;

function doFetch(deps) {
    const {apiKey} = deps;
    const endpoints = deps.endpoints ?? {balance: BALANCE_URL};
    const target = keyTarget(endpoints.balance, apiKey);
    const selected = selectedCurrency(deps.currency);
    return runFetch(deps, {
        target,
        codec,
        // The currency choice is checked here and kept out of `target`: the
        // account is the same, so changing it must not lift a 429 backoff.
        parseCached: bytes => {
            const snapshot = codec.decode(bytes, target);
            if (snapshot.selectedCurrency !== selected)
                throw new SchemaError('deepseek cache was read under another currency choice');
            return snapshot;
        },
        request: () => bearerGet(deps, endpoints.balance),
        parse: res => parseBalance(res.bodyBytes, deps.currency),
        httpErrorMessage: status => `balance request failed (HTTP ${status})`,
    });
}

export const fetchSnapshot = vendorFetch('deepseek', deps => [deps.apiKey], doFetch);
