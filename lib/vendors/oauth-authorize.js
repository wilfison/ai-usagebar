// The OAuth vendors' step before the usage request: refresh an expiring
// token, then check one is left. Pure (the cache and the refresh are passed in).
import {needsRefresh} from '../oauth/refresh.js';
import {recordHttpError} from './fetch-common.js';
import {errorResult, FAILED, loading, NO_ACCESS_TOKEN, TOKEN_REFRESH_FAILED, unansweredResult} from '../fetch-error.js';

// What a token refresh `rr` leaves the fetch with: null when the new token
// can be used, else the result to stop on. `apply(rr)` folds a successful
// refresh in and saves it, answering `{rotated, saved}`; a `saved.superseded`
// (the file holds a newer login, left alone) stops the fetch without an error.
export async function settleRefresh(rr, cache, {loginCommand, apply, retryScope = null, now = new Date()}) {
    const failed = (status = null) => ({
        ok: false,
        kind: 'error',
        code: TOKEN_REFRESH_FAILED,
        loginCommand,
        message: `token refresh failed; run \`${loginCommand}\` to re-authenticate`,
        ...(status ? {status} : {}),
    });
    if (rr.ok) {
        const {rotated, saved} = await apply(rr);
        // The CLI logged in since the fetch read the file: the tokens in
        // hand may be another account's. The next fetch reads the new login.
        if (saved.superseded)
            return loading();
        // Losing a rotated refresh token logs the user out on the next run;
        // a new access token alone is best-effort.
        if (saved.ok || !rotated)
            return null;
        await cache.writeLastError({code: FAILED, message: `refreshed token could not be saved (${saved.message}); ` +
            `the rotated refresh token is lost; re-run \`${loginCommand}\``});
        return failed();
    }
    if (rr.kind === 'http') {
        // Not its Retry-After: the pause holds the usage request too, and the
        // CLI may save a new token meanwhile.
        const recorded = await recordHttpError(cache, rr.status, rr.body, `token refresh failed (HTTP ${rr.status})`, {retryScope, now});
        return isRefreshRejection(rr.status) ? failed(rr.status) : recorded;
    }
    if (rr.kind === 'cancelled' || rr.kind === 'transport')
        return unansweredResult(rr);
    // A 2xx that cannot be used says nothing about the refresh token.
    await cache.writeLastError({code: FAILED, message: rr.message});
    return errorResult(rr);
}

// A result means the fetch stops there. `tokens` is the live
// `{accessToken, refreshToken}` that `apply(rr)` updates; `extras` is added
// to an error. With `retiredRefreshContinues`, a rejected refresh
// token goes on with the current access token instead of stopping.
export async function authorizeOAuth({tokens, expiresAtSecs, nowSecs, cache, loginCommand, refresh, apply, extras = {}, retiredRefreshContinues = false, retryScope = null}) {
    // An empty refresh token (signed out, or a flow without one) is never
    // POSTed: the token endpoint would 400 and record an auth error.
    const haveRefresh = (tokens.refreshToken ?? '').trim() !== '';
    if (haveRefresh && needsRefresh(expiresAtSecs, nowSecs)) {
        const rr = await refresh(tokens.refreshToken);
        // A retired refresh token is the empty-token case: stopping here would
        // serve the cached figure. The usage request alone decides the error.
        if (retiredRefreshContinues && rr.kind === 'http' && isRefreshRejection(rr.status)) {
            await cache.clearLastError();
            return noAccessToken(tokens, loginCommand, extras);
        }
        // A 429 from the token endpoint backs off this account only, on the fetch's clock.
        const failure = await settleRefresh(rr, cache, {loginCommand, apply: () => apply(rr), retryScope, now: new Date(nowSecs * 1000)});
        if (failure)
            return failure.kind === 'error' ? {...failure, ...extras} : failure;
    }

    return noAccessToken(tokens, loginCommand, extras);
}

// Only these call for a new login: a timeout, a rate limit or a server error
// says nothing about the refresh token.
function isRefreshRejection(status) {
    return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

// A blank token is a signed-out credentials file, not a rate limit: sent as
// `Bearer `, its 429 would arm a backoff that outlives the next login.
function noAccessToken(tokens, loginCommand, extras) {
    if ((tokens.accessToken ?? '').trim() === '')
        return {ok: false, kind: 'error', code: NO_ACCESS_TOKEN, loginCommand, message: `no access token; run \`${loginCommand}\` to log in`, ...extras};
    return null;
}
