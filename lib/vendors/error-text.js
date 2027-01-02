import {vformat, sanitizeUntrusted, PARTIAL_ECHO_NOTE} from '../format.js';
import {formatBackoff} from '../countdown.js';
import {
    HTTP, RATE_LIMITED, AUTH_REJECTED, INVALID_MAPPING, NO_ACCESS_TOKEN, TOKEN_REFRESH_FAILED, KEYRING_LOCKED,
    NETWORK, NO_API_KEY, NOT_LOGGED_IN, CREDENTIALS_UNREADABLE, isAuthStatus,
} from '../fetch-error.js';

const ERROR_WRAP_COLS = 35;

export const ICON_ERR_SERVER = 'dialog-error-symbolic';
export const ICON_ERR_CLIENT = 'dialog-warning-symbolic';

export function wrapWords(text, width) {
    const words = String(text ?? '').split(/\s+/u).filter(w => w.length > 0);
    if (words.length === 0)
        return [];

    const lines = [];
    let line = '';
    for (const w of words) {
        if (line === '')
            line = w;
        else if (line.length + 1 + w.length <= width)
            line += ` ${w}`;
        else {
            lines.push(line);
            line = w;
        }
    }
    lines.push(line);
    return lines;
}

function rateLimitedText(retryInMs, _ = (s) => s) {
    return vformat(_('rate limited; next attempt in %s'), formatBackoff(retryInMs, _));
}

function authRejectedText(status, _ = (s) => s) {
    return vformat(_('HTTP %d: authentication rejected; credentials may be missing, expired, or invalid'), status);
}

// The redaction note stands in for a whole message or body, in English
// (it is also logged); the popup shows it translated.
function untrusted(text, _) {
    return text === PARTIAL_ECHO_NOTE ? _("The provider's answer quoted the key, so it is not shown.") : text;
}

function networkText(_) {
    return _('Could not reach the server');
}

// Our text, then the provider's or the system's reason.
function withDetail(text, detail, _) {
    return [text, detail].filter(Boolean).map(t => untrusted(t, _)).join(': ');
}

// A rejected credential, with the command that signs in again when known.
function authText(e, _) {
    return e.loginCommand
        // Translators: %s is a command to run in a terminal, e.g. `claude`.
        ? `${authRejectedText(e.status, _)}. ${vformat(_('Run %s to sign in again.'), `\`${e.loginCommand}\``)}`
        : authRejectedText(e.status, _);
}

function noApiKeyText(e, _) {
    return e.envName
        // Translators: %s is the name of an environment variable, e.g. ZAI_API_KEY.
        ? vformat(_('No API key: paste one in the preferences or set the %s variable.'), e.envName)
        : _('No API key: paste one in the preferences.');
}

// The system's reason comes last, in brackets: the text before it is whole.
function unreadableText(e, _) {
    // Translators: the first %s is the path of a file, the second a command to run in a terminal, e.g. `claude`.
    const text = vformat(_('Could not read the login at %s. Run %s to sign in again.'), e.credsPath, `\`${e.loginCommand}\``);
    return e.detail ? `${text} (${e.detail})` : text;
}

// The text for an error FetchResult, by its code; a coded error is
// translated here because main.js has no translator. `texts` are a vendor's
// own codes (its adapter's `errorTexts`, `(e, _) => string`), used for both
// the error and the stale row. Any other code shows our message, then the
// provider's reason.
const ERROR_TEXT = {
    [RATE_LIMITED]: (e, _) => rateLimitedText(e.retryInMs, _),
    [AUTH_REJECTED]: authText,
    [INVALID_MAPPING]: (_e, _) => _('The custom provider mapping or extra headers are not valid; fix them in the preferences.'),
    // Translators: %s is a command to run in a terminal, e.g. `claude`.
    [NO_ACCESS_TOKEN]: (e, _) => vformat(_('No access token: run %s to log in.'), `\`${e.loginCommand}\``),
    // Translators: %s is a command to run in a terminal, e.g. `codex login`.
    [TOKEN_REFRESH_FAILED]: (e, _) => vformat(_('Token refresh failed: run %s to sign in again.'), `\`${e.loginCommand}\``),
    [KEYRING_LOCKED]: (_e, _) => _('Keyring is locked. Unlock it to read the API key.'),
    [NETWORK]: (e, _) => withDetail(networkText(_), e.detail, _),
    [NO_API_KEY]: noApiKeyText,
    [NOT_LOGGED_IN]: (e, _) =>
        // Translators: the first %s is the path of a file, the second a command to run in a terminal, e.g. `claude`.
        vformat(_('Not signed in: no login found at %s. Run %s to log in.'), e.credsPath, `\`${e.loginCommand}\``),
    [CREDENTIALS_UNREADABLE]: unreadableText,
};

export function errorText(res, _ = (s) => s, texts = {}) {
    const own = (ownText(texts, res.code) ?? ERROR_TEXT[res.code])?.(res, _);
    if (own !== undefined)
        return own;
    // A vendor code its adapter does not word (and so carries no message)
    // still says what failed.
    if (typeof res.message !== 'string')
        return Number.isInteger(res.status) ? vformat(_('HTTP %s'), res.status) : String(res.code);
    return withDetail(res.message, res.detail, _);
}

// The status line of the failure behind a stale result, by its code; a code
// without one (a parse failure) draws no row.
const ERROR_STATUS = {
    [RATE_LIMITED]: (e, _) => rateLimitedText(e.retryInMs, _),
    [AUTH_REJECTED]: authText,
    [NETWORK]: (_e, _) => networkText(_),
    // A 401/403 recorded as plain HTTP (it never is) still reads as one.
    [HTTP]: (e, _) => (isAuthStatus(e.status) ? authRejectedText(e.status, _) : vformat(_('HTTP %s'), e.status)),
};

function ownText(texts, code) {
    return Object.hasOwn(texts, code) ? texts[code] : undefined;
}

export function httpErrorRow(meta, theme, _ = (s) => s, texts = {}) {
    const e = meta.lastError;
    const status = e ? (ownText(texts, e.code) ?? ERROR_STATUS[e.code])?.(e, _) : undefined;
    if (status === undefined)
        return null;
    const server = e.status >= 500;
    // Only these show their reason; a 401/403 never does.
    const detail = e.code === NETWORK || (e.code === HTTP && !isAuthStatus(e.status)) ? e.detail : '';
    return {
        kind: 'http-error',
        icon: server ? ICON_ERR_SERVER : ICON_ERR_CLIENT,
        color: server ? theme.red : theme.orange,
        code: e.code,
        status,
        ...e.loginCommand ? {copyText: e.loginCommand} : {},
        lines: wrapWords(untrusted(sanitizeUntrusted(detail), _), ERROR_WRAP_COLS),
    };
}
