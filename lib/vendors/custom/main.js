import {sanitizeUntrusted} from '../../format.js';
import {vendorFetch, httpGet, runFetch} from '../fetch-common.js';
import {FAILED} from '../../fetch-error.js';
import {bodyText} from '../../http-util.js';
import {parseUsage, codec, targetKey, SchemaError} from './parser.js';
import {MAX_STRING_CHARS} from './values.js';
import {urlProblem, mappingKey} from './mapping.js';

function doFetch(deps) {
    const {url, allowHttp, headers, mapping, name} = deps;
    const now = deps.now ?? new Date();
    const target = targetKey(url, deps.apiKey);

    const problem = urlProblem(url, allowHttp);
    if (problem !== null)
        return Promise.resolve({ok: false, kind: 'error', code: FAILED, message: problem});

    const readUnder = mappingKey(mapping);
    const request = deps.request ?? null;
    return runFetch({...deps, now}, {
        target,
        codec,
        // The name is a pref, so a cached snapshot shows the current one.
        // The mapping and the headers are checked here and kept out of
        // `target`: the account is the same, so editing them must not lift a
        // 429 backoff.
        parseCached: bytes => {
            const snapshot = codec.decode(bytes, target);
            if (snapshot.mapping !== readUnder)
                throw new SchemaError('custom cache was read under another mapping');
            if ((snapshot.request ?? null) !== request)
                throw new SchemaError('custom cache was fetched with other headers');
            return {...snapshot, name};
        },
        request: () => httpGet(deps, url.trim(), headers),
        parse: res => ({...parseUsage(res.bodyBytes, mapping, now), request, name}),
        // The URL is never echoed: only the status.
        httpErrorMessage: status => `custom provider returned HTTP ${status}`,
        httpErrorBody: res => sanitizeUntrusted(bodyText(res), MAX_STRING_CHARS),
    });
}

export const fetchSnapshot = vendorFetch('custom', deps => [deps.apiKey, ...deps.headerSecrets ?? []], doFetch);
