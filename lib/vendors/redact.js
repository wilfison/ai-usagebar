// Keeps every secret a fetch was handed out of the cache and out of its
// result. `secrets` is a live array: one pushed mid-fetch (a token read from
// disk, a rotated one) is covered from then on. `exact` are values that may
// be ordinary words (a URL's query): only whole copies of them are removed, and
// only from the provider's words, as ours may use the same ones. Pure.
import {redactSecret} from '../format.js';
import {capDetail} from '../fetch-error.js';

const textsIn = values => values.filter(s => typeof s === 'string' && s !== '');

// Whole copies only. Longest first, as one value may hold another.
function redactExact(text, values) {
    return textsIn(values).sort((a, b) => b.length - a.length).reduce((t, value) => t.split(value).join('[key]'), text);
}

function redactAll(text, secrets) {
    return textsIn(secrets).reduce((t, s) => redactSecret(t, s), text);
}

// A FetchError (or a result, which has the same fields) without the secrets.
function redactError(error, secrets, exact) {
    const out = {...error};
    if (typeof out.message === 'string')
        out.message = redactAll(out.message, secrets);
    if (typeof out.detail === 'string')
        // The secrets go in both: a query value inside the key must not split it.
        out.detail = capDetail(redactAll(redactExact(out.detail, [...secrets, ...exact]), secrets));
    return out;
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
    const out = redactError(result, secrets, exact);
    if (out.lastError)
        out.lastError = redactError(out.lastError, secrets, exact);
    return out;
}
