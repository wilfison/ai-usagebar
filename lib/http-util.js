// Pure helpers for lib/http.js: what a request takes and the response shape it
// answers.

export function isSuccess(status) {
    return status >= 200 && status < 300;
}

export function bodyText(res) {
    return new TextDecoder().decode(res.bodyBytes ?? new Uint8Array(0));
}

// How long a Retry-After header asks to wait, in ms: whole seconds or an HTTP
// date. Null when absent or neither.
export function retryAfterMs(value, now) {
    const text = String(value ?? '').trim();
    if (/^\d+$/.test(text))
        return Number(text) * 1000;
    const at = / GMT$/.test(text) ? Date.parse(text) : NaN;
    return Number.isNaN(at) ? null : Math.max(0, at - now.getTime());
}

function isPlainObject(v) {
    if (v === null || typeof v !== 'object')
        return false;
    if (Array.isArray(v))
        return false;
    const proto = Object.getPrototypeOf(v);
    return proto === null || proto === Object.prototype;
}

export function validateHeaders(headers) {
    if (headers === undefined || headers === null)
        return {};
    if (!isPlainObject(headers))
        throw new TypeError('request: headers must be a plain object whose values are strings');
    return headers;
}

export function encodeBody(body) {
    if (body === undefined || body === null)
        return null;
    if (body instanceof Uint8Array)
        return body;
    if (typeof body === 'string')
        return new TextEncoder().encode(body);
    throw new TypeError('request: body must be string, Uint8Array, or omitted');
}

export const EMPTY = new Uint8Array(0);

export const CANCELLED = Object.freeze({kind: 'cancelled', message: 'request cancelled'});

// The response shape of a request nobody answered.
export function noAnswer(error) {
    return {status: 0, headers: {}, bodyBytes: new Uint8Array(0), error};
}

// Soup.MessageHeaders as an object with lower-cased names.
export function headersToObject(messageHeaders) {
    const result = {};
    messageHeaders.foreach((name, value) => {
        result[name.toLowerCase()] = value;
    });
    return result;
}

// A GLib.Bytes, or nothing, as a Uint8Array.
export function bytesToU8(bytes) {
    const data = bytes?.get_data?.() ?? null;
    if (data === null)
        return new Uint8Array(0);
    return data instanceof Uint8Array ? data : new Uint8Array(data);
}
