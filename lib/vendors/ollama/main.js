import {vendorFetch, bearerGet, runFetch} from '../fetch-common.js';
import {parseUsage, codec} from './parser.js';
import {keyTarget} from '../parse-common.js';

// `/api/usage` now returns request and token history, not quota.
export const USAGE_URL = 'https://ollama.com/api/balance';

// Only the API key authenticates this route; ~/.ollama/id_ed25519 is never read.
function doFetch(deps) {
    const {apiKey, plan} = deps;
    const url = deps.endpoints?.usage ?? USAGE_URL;
    const target = keyTarget(url, apiKey);
    return runFetch(deps, {
        // The plan is a pref, so a cached snapshot shows the current one.
        target,
        codec,
        parseCached: bytes => ({...codec.decode(bytes, target), plan: plan || null}),
        request: () => bearerGet(deps, url),
        parse: res => parseUsage(res.bodyBytes, plan),
        httpErrorMessage: status => `Ollama API returned HTTP ${status}`,
    });
}

export const fetchSnapshot = vendorFetch('ollama', deps => [deps.apiKey], doFetch);
