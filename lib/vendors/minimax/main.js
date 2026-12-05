import {vendorFetch, bearerGet, runFetch} from '../fetch-common.js';
import {parseRemains, codec, remainsUrl, envelopeStatus, isAuthFailure} from './parser.js';
import {keyTarget} from '../parse-common.js';

const AUTH_MESSAGE = 'MiniMax authentication failed';
const errorMessage = status => (status === 401 || status === 403 ? AUTH_MESSAGE : `MiniMax API returned HTTP ${status}`);

function doFetch(deps) {
    const {apiKey} = deps;
    const url = deps.endpoints?.remains ?? remainsUrl(deps.region);
    const target = keyTarget(url, apiKey);
    return runFetch(deps, {
        target,
        codec,
        // A rejected key arrives as HTTP 200; it is reported as the 401 it is.
        request: async () => {
            const res = await bearerGet(deps, url);
            if (!res.error && res.status === 200 && isAuthFailure(envelopeStatus(res.bodyBytes)))
                return {...res, status: 401};
            return res;
        },
        parse: res => parseRemains(res.bodyBytes),
        httpErrorMessage: errorMessage,
        // Upstream and proxy bodies can carry credentials: never stored.
        keepErrorBody: false,
    });
}

export const fetchSnapshot = vendorFetch('minimax', deps => [deps.apiKey], doFetch);
