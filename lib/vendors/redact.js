// Keeps every secret a fetch was handed out of the cache and out of its
// result. `secrets` is a live array: one pushed mid-fetch (a token read from
// disk, a rotated one) is covered from then on. Pure.
import {redactSecret} from '../format.js';

function redactAll(text, secrets) {
    return secrets.filter(s => typeof s === 'string' && s !== '').reduce((t, s) => redactSecret(t, s), text);
}

// A cache whose `.last_error` writes never carry a secret: the key is gone
// before the first point of writing, not scrubbed after. Every other call
// runs on the cache itself, so what it remembers (its dir exists) outlives
// this fetch.
export function redactingCache(cache, secrets) {
    const writeLastError = (error, ...rest) => cache.writeLastError(
        typeof error?.message === 'string' ? {...error, message: redactAll(error.message, secrets)} : error, ...rest);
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
export function redactResult(result, secrets) {
    if (!result)
        return result;
    const out = {...result};
    if (typeof out.message === 'string')
        out.message = redactAll(out.message, secrets);
    if (typeof out.lastError?.message === 'string')
        out.lastError = {...out.lastError, message: redactAll(out.lastError.message, secrets)};
    return out;
}
