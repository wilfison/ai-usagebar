import {vendorFetch, bearerGet, runFetch} from '../fetch-common.js';
import {parseBalance, codec, regionOf, targetKey} from './parser.js';

export function balanceUrl(region) {
    return `${regionOf(region).base}/v1/users/me/balance`;
}

const errorMessage = status => `Moonshot API returned HTTP ${status}`;

function doFetch(deps) {
    const {apiKey} = deps;
    const {currency} = regionOf(deps.region);
    const url = deps.endpoints?.balance ?? balanceUrl(deps.region);
    const target = targetKey(url, currency, apiKey);
    return runFetch(deps, {
        target,
        codec,
        request: () => bearerGet(deps, url),
        parse: res => parseBalance(res.bodyBytes, currency),
        httpErrorMessage: errorMessage,
        keepErrorBody: false,
    });
}

export const fetchSnapshot = vendorFetch('moonshot', deps => [deps.apiKey], doFetch);
