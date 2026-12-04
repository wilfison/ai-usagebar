import {sanitizeUntrusted} from '../../format.js';
import {vendorFetch, httpGet, runFetch} from '../fetch-common.js';
import {bodyText} from '../../http-util.js';
import {parseUsage, snapshotToCacheJson, parseCacheJson, targetKey, MAX_STRING_CHARS} from './parser.js';
import {urlProblem} from './mapping.js';

function doFetch(deps) {
    const {cache, url, allowHttp, headers, mapping, name} = deps;
    const now = deps.now ?? new Date();
    const target = targetKey(url, deps.apiKey);

    const problem = urlProblem(url, allowHttp);
    if (problem !== null)
        return Promise.resolve({ok: false, kind: 'error', message: problem});

    return runFetch({
        cache,
        now,
        cacheTtlMs: deps.cacheTtlMs,
        // The name is a pref, so a cached snapshot shows the current one.
        target,
        parseCached: bytes => ({...parseCacheJson(bytes, target), name}),
        request: () => httpGet(deps, url.trim(), headers),
        parse: res => ({...parseUsage(res.bodyBytes, mapping, now), name}),
        toCache: snap => snapshotToCacheJson(snap, target),
        // The URL is never echoed: only the status.
        httpErrorMessage: status => `custom provider returned HTTP ${status}`,
        httpErrorBody: res => sanitizeUntrusted(bodyText(res), MAX_STRING_CHARS),
    });
}

export const fetchSnapshot = vendorFetch('custom', deps => [deps.apiKey], doFetch);
