import {sanitizeUntrusted} from '../../format.js';
import {vendorFetch, httpGet, runFetch} from '../fetch-common.js';
import {FAILED} from '../../fetch-error.js';
import {bodyText} from '../../http-util.js';
import {parseUsage, codec, targetKey, MAX_STRING_CHARS, SchemaError} from './parser.js';
import {urlProblem, scaleKey} from './mapping.js';

function doFetch(deps) {
    const {url, allowHttp, headers, mapping, name} = deps;
    const now = deps.now ?? new Date();
    const target = targetKey(url, deps.apiKey);

    const problem = urlProblem(url, allowHttp);
    if (problem !== null)
        return Promise.resolve({ok: false, kind: 'error', code: FAILED, message: problem});

    const scales = scaleKey(mapping);
    return runFetch({...deps, now}, {
        target,
        codec,
        // The name is a pref, so a cached snapshot shows the current one.
        // The scales are checked here and kept out of `target`: the account
        // is the same, so changing one must not lift a 429 backoff.
        parseCached: bytes => {
            const snapshot = codec.decode(bytes, target);
            if ((snapshot.scales ?? null) !== scales)
                throw new SchemaError('custom cache was read under another scale');
            return {...snapshot, name};
        },
        request: () => httpGet(deps, url.trim(), headers),
        parse: res => ({...parseUsage(res.bodyBytes, mapping, now), name}),
        // The URL is never echoed: only the status.
        httpErrorMessage: status => `custom provider returned HTTP ${status}`,
        httpErrorBody: res => sanitizeUntrusted(bodyText(res), MAX_STRING_CHARS),
    });
}

export const fetchSnapshot = vendorFetch('custom', deps => [deps.apiKey, ...deps.headerSecrets ?? []], doFetch);
