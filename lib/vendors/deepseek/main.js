import {vendorFetch, bearerGet, runFetch} from '../fetch-common.js';
import {parseBalance, codec} from './parser.js';
import {keyTarget} from '../parse-common.js';

export const BASE_URL = 'https://api.deepseek.com';
export const BALANCE_URL = `${BASE_URL}/user/balance`;

function doFetch(deps) {
    const {apiKey} = deps;
    const endpoints = deps.endpoints ?? {balance: BALANCE_URL};
    const target = keyTarget(endpoints.balance, apiKey);
    return runFetch(deps, {
        target,
        codec,
        request: () => bearerGet(deps, endpoints.balance),
        parse: res => parseBalance(res.bodyBytes),
        httpErrorMessage: status => `balance request failed (HTTP ${status})`,
    });
}

export const fetchSnapshot = vendorFetch('deepseek', deps => [deps.apiKey], doFetch);
