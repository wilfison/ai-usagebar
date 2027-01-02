// The one shape of a fetch failure, `FetchError`:
//   {code, status?, message?, detail?, loginCommand?, retryInMs?, envName?, credsPath?}
// An error FetchResult is `{ok: false, kind: 'error', ...FetchError}` and a
// stale one carries the failure behind it as `lastError`, in the same shape
// (it is also what `.last_error` stores). `code` is always symbolic; `status`
// is the HTTP status when there was one; `message` is always our text and
// `detail` the provider's, or the system's for `network` and an unreadable
// login. `envName` and `credsPath`, what a missing credential's text names, are
// kept in memory only. Pure.
import {sanitizeUntrusted} from './format.js';
import {parseJsonObject} from './json.js';

// Any HTTP status that is none of the below.
export const HTTP = 'http';
// A failure with no HTTP status: a parse error, a token that could not be
// saved. Never drawn as an HTTP error row.
export const FAILED = 'failed';
export const RATE_LIMITED = 'rate-limited';
export const AUTH_REJECTED = 'auth-rejected';
export const INVALID_MAPPING = 'invalid-mapping';
// OAuth stops the popup words itself; `loginCommand` rides along.
export const NO_ACCESS_TOKEN = 'no-access-token';
export const TOKEN_REFRESH_FAILED = 'token-refresh-failed';
// The commands that sign in again, each of them: the popup copies one for the
// person to run, so nothing else may come from `.last_error`.
export const LoginCommand = Object.freeze({CLAUDE: 'claude', CODEX: 'codex login', KIMI: 'kimi'});
// A secret the fetch needs is in a locked keyring; nothing was sent.
export const KEYRING_LOCKED = 'keyring-locked';
// A missing credential; nothing was sent. `no-api-key` has the `envName` that
// was looked up, the login file's two its `credsPath`.
export const NO_API_KEY = 'no-api-key';
export const NOT_LOGGED_IN = 'not-logged-in';
export const CREDENTIALS_UNREADABLE = 'credentials-unreadable';
// Nobody answered: no route, no such host, a TLS failure, a timeout.
export const NETWORK = 'network';

export const CODES = Object.freeze([
    HTTP, FAILED, RATE_LIMITED, AUTH_REJECTED, INVALID_MAPPING, NO_ACCESS_TOKEN, TOKEN_REFRESH_FAILED, KEYRING_LOCKED,
    NETWORK, NO_API_KEY, NOT_LOGGED_IN, CREDENTIALS_UNREADABLE,
]);

// A vendor may add its own codes (Mistral's `billing-permission`), worded by
// its adapter's `errorTexts`; any lowercase kebab-case word is one.
export function isCode(code) {
    return typeof code === 'string' && /^[a-z][a-z-]*$/u.test(code);
}

export function isAuthStatus(status) {
    return status === 401 || status === 403;
}

const MAX_DETAIL_CHARS = 300;
const MAX_READ_CHARS = 16_384;

// Only for a text already redacted: a secret cut short by the cap would no
// longer be found.
export function capDetail(text) {
    return Array.from(text).slice(0, MAX_DETAIL_CHARS).join('').trimEnd();
}

function oneLine(text) {
    return sanitizeUntrusted(text, MAX_READ_CHARS).replace(/\s+/gu, ' ').trim();
}

// A message field that holds a whole page or JSON, as a proxy may put there.
const NESTED_BODY = /^(?:<(?:!doctype|\?xml|html|head|body)\b|[{[]\s*["{[])/iu;

// What a message field of an answer says, on one line. Not capped yet (see
// capDetail).
export function reasonOf(text) {
    const line = oneLine(text);
    return NESTED_BODY.test(line) ? '' : line;
}

// The reason an error answer gives. Never the rest of the body, which can name
// the account or be a proxy's page: a JSON object with no known message field,
// markup, and JSON cut short or malformed all read as ''. A string `error` is
// last: beside a message it is a code or the status phrase.
export function errorMessageOf(body) {
    const obj = parseJsonObject(body);
    if (obj === null) {
        const line = oneLine(body);
        return /^[<{[]/u.test(line) ? '' : line;
    }
    return reasonOf([obj.error_description, obj.error?.message, obj.message, obj.msg, obj.detail, obj.error]
        .find(v => typeof v === 'string' && v.trim() !== ''));
}

const detailField = detail => (typeof detail === 'string' && detail !== '' ? {detail} : {});

// What an HTTP failure may keep: a 401/403 body can echo a credential, so only
// its status survives; any other one leaves its message, if any. `classify`
// may name a status more precisely (Mistral's 403) with a code (`isCode`;
// anything else would not read back from `.last_error`); it keeps no body.
export function httpError(status, body, classify = () => null) {
    const code = classify(status);
    if (isCode(code))
        return {code, status};
    if (isAuthStatus(status))
        return {code: AUTH_REJECTED, status};
    return {code: HTTP, status, ...detailField(errorMessageOf(body))};
}

// A new object each time: a caller may annotate the result it gets.
export function loading() {
    return {ok: false, kind: 'loading'};
}

// The system's `reason` may name the host, so it is a `detail`, which the
// journal never gets.
export function networkError(reason) {
    return {code: NETWORK, message: 'could not reach the server', ...detailField(reason)};
}

// The result of a request that got no answer, from the error of lib/http.js:
// one cancelled is no failure.
export function unansweredResult({kind, message}) {
    return kind === 'cancelled' ? loading() : {ok: false, kind: 'error', ...networkError(message)};
}

// `e` may carry fields of a FetchError: a `code` of its own (an errno is none),
// the provider's reason as `detail`, and what its text names.
export function errorResult(e) {
    const named = ['loginCommand', 'envName', 'credsPath'].filter(k => e?.[k]).map(k => [k, e[k]]);
    return {ok: false, kind: 'error', code: isCode(e?.code) ? e.code : FAILED, message: e?.message ?? String(e),
        ...detailField(e?.detail), ...Object.fromEntries(named)};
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
// older release stored the body of an HTTP error as its `message`: only the
// reason in it is read.
export function parseFetchError(text) {
    const plain = /^(\d+)(?:\n([\s\S]*))?$/u.exec(text);
    if (plain)
        return parseLegacy(plain);
    const v = parseJsonObject(text);
    if (v === null || !isCode(v.code))
        return null;
    const out = {code: v.code};
    if (Number.isInteger(v.status))
        out.status = v.status;
    if (typeof v.message === 'string' && v.code !== HTTP)
        out.message = v.message;
    const legacy = v.code === HTTP && typeof v.message === 'string' ? errorMessageOf(v.message) : '';
    Object.assign(out, detailField(v.detail ?? legacy));
    if (Object.values(LoginCommand).includes(v.loginCommand))
        out.loginCommand = v.loginCommand;
    if (Number.isFinite(v.retryInMs))
        out.retryInMs = v.retryInMs;
    return out;
}

// Only the FetchError fields, for `.last_error`.
export function serializeFetchError({code, status, message, detail, loginCommand, retryInMs}) {
    return JSON.stringify({code, status, message, detail, loginCommand, retryInMs});
}
