// Shared building blocks of the vendor parsers.

import {isObject} from '../json.js';
import {keyFingerprint} from '../key-fingerprint.js';

export {isObject};

export const SESSION_MS = 5 * 3600 * 1000;
export const WEEKLY_MS = 7 * 86400 * 1000;
export const MONTH_MS = 30 * 86400 * 1000;

export class SchemaError extends Error {
    // `detail` is what the provider said, kept apart from our text.
    constructor(message, detail = '') {
        super(message);
        this.name = 'SchemaError';
        this.detail = detail;
    }
}

export function isFiniteNumber(v) {
    return typeof v === 'number' && Number.isFinite(v);
}

export function decodeText(bytesOrText) {
    return bytesOrText instanceof Uint8Array ? new TextDecoder().decode(bytesOrText) : String(bytesOrText);
}

// `what` names the document in the error ("zai quota response unparseable: …").
export function decodeJson(bytesOrText, what, {reviver} = {}) {
    try {
        return JSON.parse(decodeText(bytesOrText), reviver);
    } catch (e) {
        throw new SchemaError(`${what} unparseable: ${e?.message ?? e}`);
    }
}

export function decodeJsonObject(bytesOrText, what, opts = {}) {
    const obj = decodeJson(bytesOrText, what, opts);
    if (!isObject(obj))
        throw new SchemaError(`${what}: top-level value is not an object`);
    return obj;
}

export function parseInstant(v) {
    if (typeof v !== 'string')
        return null;
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t);
}

const CURRENCY_CODE = /^[A-Z]{3}$/u;

// A plausible ISO 4217 alpha code, safe to embed verbatim in a label.
export function isCurrencyCode(v) {
    return typeof v === 'string' && CURRENCY_CODE.test(v);
}

export function capitalize(s) {
    if (!s)
        return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
}

// The cache target of a keyed endpoint: a reading of another key or endpoint
// is never shown.
export function keyTarget(url, apiKey) {
    return `${url}|key:${keyFingerprint(apiKey)}`;
}
