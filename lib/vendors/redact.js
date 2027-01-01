// Keeps every secret a fetch was handed out of the cache and out of its
// result. `secrets` is a live array: one pushed mid-fetch (a token read from
// disk, a rotated one) is covered from then on. `exact` are values that may
// be ordinary words (a URL's query): only whole copies of them are removed, and
// only from the provider's words, as ours may use the same ones. Pure.
import {redactSecret} from '../format.js';
import {HTTP, MAX_ERROR_MESSAGE_CHARS} from '../fetch-error.js';

const MIN_CUT_CHARS = 8;

// The start of `value` that `text` ends in, '' when it is too short to matter.
function cutCopy(text, value) {
    for (let n = value.length - 1; n >= MIN_CUT_CHARS; n--) {
        if (text.endsWith(value.slice(0, n)))
            return value.slice(0, n);
    }
    return '';
}

// Longest first, as one value may hold another. A text at the length cap may
// end in a copy the cap itself cut short, which no whole match would find; it
// is one character under when the cap fell on a space.
function redactExact(text, values) {
    const capped = text.length >= MAX_ERROR_MESSAGE_CHARS - 1;
    return [...values].sort((a, b) => b.length - a.length).reduce((t, value) => {
        const out = t.split(value).join('[key]');
        const cut = capped ? cutCopy(out, value) : '';
        return cut === '' ? out : `${out.slice(0, -cut.length)}[key]`;
    }, text);
}

function redactAll(text, secrets) {
    return secrets.filter(s => typeof s === 'string' && s !== '').reduce((t, s) => redactSecret(t, s), text);
}

// A FetchError with the secrets out of its message, the provider's own when
// the failure is a plain HTTP one.
function redactError(error, secrets, exact) {
    if (typeof error?.message !== 'string')
        return error;
    const message = error.code === HTTP ? redactExact(error.message, exact) : error.message;
    return {...error, message: redactAll(message, secrets)};
}

// A cache whose `.last_error` writes never carry a secret: the key is gone
// before the first point of writing, not scrubbed after. Every other call
// runs on the cache itself, so what it remembers (its dir exists) outlives
// this fetch.
export function redactingCache(cache, secrets, exact = []) {
    const writeLastError = error => cache.writeLastError(redactError(error, secrets, exact));
    return new Proxy(cache, {
        get(target, prop) {
            if (prop === 'writeLastError')
                return writeLastError;
            const v = Reflect.get(target, prop, target);
            return typeof v === 'function' ? v.bind(target) : v;
        },
    });
}

// The text a result carries to the UI, with the same secrets removed.
export function redactResult(result, secrets, exact = []) {
    if (!result)
        return result;
    const out = {...result};
    if (typeof out.message === 'string')
        out.message = redactAll(out.message, secrets);
    if (typeof out.detail === 'string')
        out.detail = redactAll(redactExact(out.detail, exact), secrets);
    if (out.lastError)
        out.lastError = redactError(out.lastError, secrets, exact);
    return out;
}
