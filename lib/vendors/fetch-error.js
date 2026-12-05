// The one shape of a fetch failure, `FetchError`:
//   {code, status?, message?, loginCommand?, retryInMs?}
// An error FetchResult is `{ok: false, kind: 'error', ...FetchError}` and a
// stale one carries the failure behind it as `lastError`, in the same shape
// (it is also what `.last_error` stores). `code` is always symbolic; `status`
// is the HTTP status when there was one. Pure.
import {sanitizeUntrusted} from '../format.js';

// Any HTTP status that is none of the below; `message` is the response body.
export const HTTP = 'http';
// A failure with no HTTP status: a parse error, unreadable credentials, a
// token that could not be saved. Never drawn as an HTTP error row.
export const FAILED = 'failed';
export const RATE_LIMITED = 'rate-limited';
export const AUTH_REJECTED = 'auth-rejected';
export const INVALID_MAPPING = 'invalid-mapping';
// A key that may not read billing usage (Mistral's 403).
export const BILLING_PERMISSION = 'billing-permission';
// OAuth stops the popup words itself; `loginCommand` rides along.
export const NO_ACCESS_TOKEN = 'no-access-token';
export const TOKEN_REFRESH_FAILED = 'token-refresh-failed';

export const CODES = Object.freeze([
    HTTP, FAILED, RATE_LIMITED, AUTH_REJECTED, INVALID_MAPPING, BILLING_PERMISSION, NO_ACCESS_TOKEN, TOKEN_REFRESH_FAILED,
]);

export function isAuthStatus(status) {
    return status === 401 || status === 403;
}

// What an HTTP failure may keep: a 401/403 body can echo a credential, so only
// its status survives; any other body is sanitized and capped. `classify`
// may name a status more precisely (Mistral's 403) with one of CODES (any
// other would not read back from `.last_error`); its code keeps no body.
export function httpError(status, body, classify = () => null) {
    const code = classify(status);
    if (CODES.includes(code))
        return {code, status};
    if (isAuthStatus(status))
        return {code: AUTH_REJECTED, status};
    return {code: HTTP, status, message: sanitizeUntrusted(body, 4096)};
}

export function errorResult(e) {
    return {ok: false, kind: 'error', code: FAILED, message: e?.message ?? String(e)};
}

// An older release's `.last_error`: "<status>\n<body>", status 0 for a
// failure with none. Read as the FetchError it would be written as today.
function parseLegacy(m) {
    const status = Number(m[1]);
    if (status === 0)
        return {code: FAILED, message: m[2] ?? ''};
    return httpError(status, m[2] ?? '');
}

// A FetchError read back from `.last_error`, or null when it is not one.
export function parseFetchError(text) {
    const legacy = /^(\d+)(?:\n([\s\S]*))?$/u.exec(text);
    if (legacy)
        return parseLegacy(legacy);
    let v;
    try {
        v = JSON.parse(text);
    } catch (_e) {
        return null;
    }
    if (v === null || typeof v !== 'object' || Array.isArray(v) || !CODES.includes(v.code))
        return null;
    const out = {code: v.code};
    if (Number.isInteger(v.status))
        out.status = v.status;
    if (typeof v.message === 'string')
        out.message = v.message;
    if (typeof v.loginCommand === 'string')
        out.loginCommand = v.loginCommand;
    if (Number.isFinite(v.retryInMs))
        out.retryInMs = v.retryInMs;
    return out;
}

// Only the FetchError fields, for `.last_error`.
export function serializeFetchError({code, status, message, loginCommand, retryInMs}) {
    return JSON.stringify({code, status, message, loginCommand, retryInMs});
}
