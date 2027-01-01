// The one shape of a fetch failure, `FetchError`:
//   {code, status?, message?, loginCommand?, retryInMs?}
// An error FetchResult is `{ok: false, kind: 'error', ...FetchError}` (with the
// provider's own words apart from ours, in `detail`) and a
// stale one carries the failure behind it as `lastError`, in the same shape
// (it is also what `.last_error` stores). `code` is always symbolic; `status`
// is the HTTP status when there was one. Pure.
import {sanitizeUntrusted} from './format.js';
import {isObject, parseJsonObject} from './json.js';

// Any HTTP status that is none of the below; `message` is the provider's own.
export const HTTP = 'http';
// A failure with no HTTP status: a parse error, unreadable credentials, a
// token that could not be saved. Never drawn as an HTTP error row.
export const FAILED = 'failed';
export const RATE_LIMITED = 'rate-limited';
export const AUTH_REJECTED = 'auth-rejected';
export const INVALID_MAPPING = 'invalid-mapping';
// OAuth stops the popup words itself; `loginCommand` rides along.
export const NO_ACCESS_TOKEN = 'no-access-token';
export const TOKEN_REFRESH_FAILED = 'token-refresh-failed';
// A secret the fetch needs is in a locked keyring; nothing was sent.
export const KEYRING_LOCKED = 'keyring-locked';

export const CODES = Object.freeze([
    HTTP, FAILED, RATE_LIMITED, AUTH_REJECTED, INVALID_MAPPING, NO_ACCESS_TOKEN, TOKEN_REFRESH_FAILED, KEYRING_LOCKED,
]);

// A vendor may add its own codes (Mistral's `billing-permission`), worded by
// its adapter's `errorTexts`; any lowercase kebab-case word is one.
export function isCode(code) {
    return typeof code === 'string' && /^[a-z][a-z-]*$/u.test(code);
}

export function isAuthStatus(status) {
    return status === 401 || status === 403;
}

export const MAX_ERROR_MESSAGE_CHARS = 300;

// The reason an error answer gives, on one line. Never the rest of the body,
// which can name the account or be a proxy's page: a JSON object with no known
// message field, HTML, and JSON cut short or malformed all read as ''.
// Idempotent, so what was stored can go through it again when read, where it
// may start with the `[key]` of a redaction.
export function errorMessageOf(text) {
    const obj = parseJsonObject(text);
    const candidate = obj === null
        ? text
        : [isObject(obj.error) ? obj.error.message : obj.error, obj.message, obj.msg, obj.detail, obj.error_description]
            .find(v => typeof v === 'string' && v.trim() !== '');
    const line = sanitizeUntrusted(candidate).replace(/\s+/gu, ' ').trim();
    if (/^(?!\[key\])[<{[]/u.test(line))
        return '';
    return Array.from(line).slice(0, MAX_ERROR_MESSAGE_CHARS).join('').trimEnd();
}

// What an HTTP failure may keep: a 401/403 body can echo a credential, so only
// its status survives; any other one leaves its message. `classify`
// may name a status more precisely (Mistral's 403) with a code (`isCode`;
// anything else would not read back from `.last_error`); it keeps no body.
export function httpError(status, body, classify = () => null) {
    const code = classify(status);
    if (isCode(code))
        return {code, status};
    if (isAuthStatus(status))
        return {code: AUTH_REJECTED, status};
    return {code: HTTP, status, message: errorMessageOf(body)};
}

// A new object each time: a caller may annotate the result it gets.
export function loading() {
    return {ok: false, kind: 'loading'};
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

// A FetchError read back from `.last_error`, or null when it is not one. An
// older release stored the whole body of an HTTP error: only its message is read.
export function parseFetchError(text) {
    const legacy = /^(\d+)(?:\n([\s\S]*))?$/u.exec(text);
    if (legacy)
        return parseLegacy(legacy);
    const v = parseJsonObject(text);
    if (v === null || !isCode(v.code))
        return null;
    const out = {code: v.code};
    if (Number.isInteger(v.status))
        out.status = v.status;
    if (typeof v.message === 'string')
        out.message = v.code === HTTP ? errorMessageOf(v.message) : v.message;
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
