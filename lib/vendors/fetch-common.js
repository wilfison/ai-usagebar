// The fetch every vendor `main.js` runs (runFetch), its 429 backoff and
// stale fallback, and the request helpers. Pure JS (the cache is
// duck-typed), so this is unit-tested directly. The error shape is in
// lib/fetch-error.js, redaction in redact.js, the OAuth step in oauth-authorize.js.

import {isSuccess, bodyText, retryAfterMs} from '../http-util.js';
import {keyFingerprint} from '../key-fingerprint.js';
import {errorResult, httpError, networkError, unansweredResult, AUTH_REJECTED, FAILED, NETWORK, RATE_LIMITED} from '../fetch-error.js';
import {UNDER_ONE_POLL_MS} from '../poll-loop.js';
import {redactingCache, redactResult} from './redact.js';

export const CACHE_TTL_MS = 60_000;
export const HTTP_TIMEOUT_MS = 10_000;

const _locks = new Map();

// Serialize calls that share a key (the cache dir) so concurrent fetches for
// one vendor don't double-request or race the cache writes. The poller's
// FetchGuard already holds one fetch per vendor, but it belongs to one
// Controller: a disable and enable (the screen lock) builds a new one while
// the old one's fetch may still be in flight, and only this module-level
// lock spans both. The chain is kept
// rejection-free so a failing `fn` never surfaces as an unhandled rejection.
export function withMutex(key, fn) {
    const prev = _locks.get(key) ?? Promise.resolve();
    const result = prev.then(fn, fn);
    _locks.set(key, result.then(() => {}, () => {}));
    return result;
}

// A 429 pauses every request to that vendor at least this long, so the poll
// does not keep the block alive.
export const RETRY_AFTER_MS = UNDER_ONE_POLL_MS;
// The longest pause a Retry-After header gets.
export const MAX_RETRY_AFTER_MS = 3600_000;

// When a backoff is active, the epoch ms it lifts at; otherwise null.
// `scope` limits it to the account that was rate-limited.
export async function underBackoff(cache, now, scope = null) {
    const until = await cache.readRetryAfter(scope, {nowMs: now.getTime(), maxMs: MAX_RETRY_AFTER_MS});
    return until !== null && until > now.getTime() ? until : null;
}

// Records a redacted HTTP failure in `.last_error`; the result carries the
// vendor's `message` too. A 429 from any endpoint (usage or token) arms the
// backoff, as long as its `retryAfter` header asks within the two limits
// above, for `retryScope` only when given; `classify` may name a status
// more precisely (see httpError); a `loginCommand` is kept with a rejected
// credential, so a stale card can say how to sign in again.
export async function recordHttpError(cache, status, body, message, {retryScope = null, retryAfter, classify, loginCommand, now = new Date()} = {}) {
    const e = httpError(status, body, classify);
    if (loginCommand && e.code === AUTH_REJECTED)
        e.loginCommand = loginCommand;
    if (status === 429) {
        const pauseMs = Math.min(MAX_RETRY_AFTER_MS, Math.max(RETRY_AFTER_MS, retryAfterMs(retryAfter, now) ?? 0));
        await cache.writeRetryAfter(now.getTime() + pauseMs, retryScope);
    }
    await cache.writeLastError(e);
    return {ok: false, kind: 'error', ...e, message: e.code === AUTH_REJECTED ? `HTTP ${status}: authentication rejected` : message};
}

// Past this age a cached figure is history, not usage: the failure is shown instead.
export const MAX_STALE_MS = 7 * 86400 * 1000;

// A stale `ok:true` result from the cached payload, or `original` (the result
// that caused the fallback) when nothing usable is cached (absent, older than
// MAX_STALE_MS, or unparseable). `parse(bytes) → snapshot` is the vendor's
// pure parser and may throw. `lastError` is the failure the result carries;
// by default the one recorded in `.last_error`.
export async function staleResult(cache, parse, original, lastError = undefined) {
    const bytes = await cache.maybePayload();
    if (bytes === null)
        return original;
    const ageMs = await cache.payloadAgeMs() ?? 0;
    if (ageMs > MAX_STALE_MS)
        return original;
    try {
        return {
            ok: true,
            snapshot: parse(bytes),
            stale: true,
            lastError: lastError === undefined ? await cache.readLastError() : lastError,
            cacheAgeMs: ageMs,
        };
    } catch (_) {
        return original;
    }
}

// What answers without a request: a fresh cache, or under a 429 backoff the
// stale one (its error when nothing is cached). Null when a request is due.
async function withoutRequest(cache, parseCached, {now, cacheTtlMs, retryScope}) {
    const fresh = await cache.freshPayload(cacheTtlMs);
    if (fresh !== null) {
        try {
            return {ok: true, snapshot: parseCached(fresh, {fresh: true}), stale: false, lastError: null, cacheAgeMs: await cache.payloadAgeMs() ?? 0};
        } catch (_) {
            // Corrupt fresh cache, or one to fetch again: fall through to a live fetch.
        }
    }

    const backoffUntil = await underBackoff(cache, now, retryScope);
    if (backoffUntil === null)
        return null;
    const e = {code: RATE_LIMITED, retryInMs: backoffUntil - now.getTime()};
    return staleResult(cache, parseCached, {ok: false, kind: 'error', ...e}, e);
}

// The error result of a failure of free form, also left in `.last_error`.
async function recordFailure(cache, e) {
    const result = errorResult(e);
    await cache.writeLastError({code: FAILED, message: result.message, detail: result.detail});
    return result;
}

// `{snapshot}` from `parse`, or the `{error}` result of one that throws.
async function parseOrRecord(cache, parse) {
    try {
        return {snapshot: parse()};
    } catch (e) {
        return {error: await recordFailure(cache, e)};
    }
}

// What a fetch with an unanswered request ends in: an answer over the size
// limit is recorded; a request nobody answered is not, as the next poll may
// connect; one cancelled is no failure.
async function noAnswerResult(cache, responses, errorExtras) {
    const errors = responses.map(r => r.error).filter(Boolean);
    if (errors.some(e => e.kind === 'too_large'))
        return {...await recordFailure(cache, {message: 'the response is too large'}), ...errorExtras};
    const result = unansweredResult(errors.find(e => e.kind !== 'cancelled') ?? errors[0]);
    return result.kind === 'error' ? {...result, ...errorExtras} : result;
}

// The fetch every vendor runs: a fresh cache answers alone; under a 429
// backoff nothing is sent; `authorize({retryScope, now})` may stop before the request (its
// result falls back to the cache); a transport failure falls back too, naming
// itself but never recorded, an answer over the size limit is a recorded error; a 2xx is parsed
// before it is cached; any other status is recorded and falls back. `request`
// may answer one response or a list, and `parse` gets the same value. `extra` (an optional detail that never
// fails, e.g. through optionalRequest) runs beside `request` and reaches
// `parse` and `enrich` as their second argument. `target` (the account the
// cache is bound to) scopes the 429 backoff too, so a replaced key does not
// inherit it. `deps` gives the cache, `now` and `cacheTtlMs`; `codec` reads
// and writes the cache unless `parseCached` / `toCache` say otherwise;
// `parseCached` is told a `fresh` one, which it may refuse (throw) and still
// take as stale. A
// response body that may carry credentials is dropped with
// `keepErrorBody: false`; `classifyStatus` names a status (see httpError);
// `loginCommand` goes on a rejected credential, `errorExtras` on any error.
export async function runFetch(deps, {
    target = null, codec,
    parseCached = bytes => codec.decode(bytes, target),
    toCache = snapshot => codec.encode(snapshot, target),
    authorize, request, extra, parse, enrich,
    httpErrorMessage, keepErrorBody = true,
    classifyStatus,
    errorExtras = {}, loginCommand,
}) {
    const {cache, now = new Date(), cacheTtlMs = CACHE_TTL_MS} = deps;
    // A network failure is not in `.last_error`, so the result itself carries it.
    const staleOr = original => staleResult(cache, parseCached, original,
        original.code === NETWORK ? networkError(original.detail) : undefined);
    const retryScope = target === null ? null : keyFingerprint(target);

    const unasked = await withoutRequest(cache, parseCached, {now, cacheTtlMs, retryScope});
    if (unasked)
        return unasked;

    if (authorize) {
        const blocked = await authorize({retryScope, now});
        if (blocked)
            return staleOr(blocked);
    }

    const [answer, more] = await Promise.all([request(), extra ? extra() : null]);
    const responses = Array.isArray(answer) ? answer : [answer];
    if (responses.some(r => r.error))
        return staleOr(await noAnswerResult(cache, responses, errorExtras));

    const failed = responses.find(r => !isSuccess(r.status));
    if (failed) {
        const recorded = await recordHttpError(cache, failed.status, keepErrorBody ? bodyText(failed) : '',
            httpErrorMessage(failed.status), {retryScope, retryAfter: failed.headers['retry-after'], classify: classifyStatus, loginCommand, now});
        return staleOr({...recorded, ...errorExtras});
    }

    const parsed = await parseOrRecord(cache, () => parse(answer, more));
    if (parsed.error)
        return staleOr({...parsed.error, ...errorExtras});
    const snapshot = enrich ? await enrich(parsed.snapshot, more) : parsed.snapshot;
    await cache.writePayload(toCache(snapshot));
    return {ok: true, snapshot, stale: false, lastError: null, cacheAgeMs: 0, fromNetwork: true};
}

// A vendor's `fetchSnapshot`: serialized per cache dir, with the secrets
// `secretsOf(deps)` names kept out of the cache and the result. `doFetch`
// gets the live list as `deps.secrets`, to push the ones it only learns
// mid-fetch (OAuth tokens read from disk, a rotated one). `exactOf(deps)`
// names values removed only where they are quoted whole (see redact.js).
export function vendorFetch(id, secretsOf, doFetch, exactOf = () => []) {
    return deps => withMutex(deps?.cache?.dir ?? id, async () => {
        const secrets = secretsOf(deps ?? {}).filter(s => typeof s === 'string' && s !== '');
        const exact = exactOf(deps ?? {});
        const cache = deps?.cache ? redactingCache(deps.cache, secrets, exact) : deps?.cache;
        return redactResult(await doFetch({...deps, cache, secrets}), secrets, exact);
    });
}

export function httpGet(deps, url, headers) {
    return deps.http({method: 'GET', url, headers, timeoutMs: HTTP_TIMEOUT_MS, cancellable: deps.signal ?? undefined});
}

export function bearerGet(deps, url, key = deps.apiKey) {
    return httpGet(deps, url, {Authorization: `Bearer ${key}`, Accept: 'application/json'});
}

// A request whose failure (transport, HTTP or parse) never costs the fetch:
// it answers `fallback`, and the body is dropped unread.
export async function optionalRequest(pending, parse, fallback) {
    try {
        const res = await pending;
        if (res.error || !isSuccess(res.status))
            return fallback;
        return parse(res);
    } catch (_) {
        return fallback;
    }
}
