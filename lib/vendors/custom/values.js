// Reads one value of the response through the mapping's JSON pointers. A
// pointer that finds nothing, or the wrong type, throws a SchemaError.
import {sanitizeUntrusted} from '../../format.js';
import {resolve} from '../../json-pointer.js';
import {SchemaError, isFiniteNumber} from '../parse-common.js';

export const MAX_STRING_CHARS = 200;
// A Unix epoch at or above this is read as milliseconds, below it as seconds.
const EPOCH_MS_THRESHOLD = 1e11;
// Plain decimal or exponent notation only: "1,234", "inf" and "0x10" are not numbers here.
const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/u;

// Every string of the response is untrusted: sanitized, capped and on one line.
export function clean(s) {
    return sanitizeUntrusted(s, MAX_STRING_CHARS).replace(/\n/gu, ' ');
}

export function typeName(v) {
    if (v === null)
        return 'null';
    if (Array.isArray(v))
        return 'an array';
    return `a ${typeof v}`;
}

export function lookup(body, pointer) {
    const v = resolve(body, pointer);
    if (v === undefined)
        throw new SchemaError(`custom: ${pointer} is missing`);
    return v;
}

function parseNumericString(s) {
    const t = s.trim();
    if (!NUMERIC.test(t))
        return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
}

export function readNumber(body, pointer) {
    const v = lookup(body, pointer);
    if (isFiniteNumber(v))
        return v;
    if (typeof v === 'string') {
        const n = parseNumericString(v);
        if (n !== null)
            return n;
        throw new SchemaError(`custom: ${pointer} is a string that does not hold a number`);
    }
    throw new SchemaError(`custom: ${pointer} is ${typeName(v)}, expected a number`);
}

// A row's optional `scale` multiplies what it reads (cents to dollars, a
// fraction to a percentage).
export function scaled(n, pointer, scale) {
    const out = n * (scale ?? 1);
    if (!Number.isFinite(out))
        throw new SchemaError(`custom: ${pointer} is too large for its scale`);
    return out;
}

export function readScaled(body, pointer, scale) {
    return scaled(readNumber(body, pointer), pointer, scale);
}

function epochToDate(n) {
    if (!Number.isFinite(n) || n < 0)
        return null;
    return new Date(n < EPOCH_MS_THRESHOLD ? Math.trunc(n) * 1000 : Math.trunc(n));
}

export function readTimestamp(body, pointer) {
    const v = lookup(body, pointer);
    let date = null;
    if (typeof v === 'number') {
        date = epochToDate(v);
    } else if (typeof v === 'string') {
        const n = parseNumericString(v);
        if (n !== null) {
            date = epochToDate(n);
        } else if (/^\d{4}-\d{2}-\d{2}T/u.test(v.trim())) {
            const t = Date.parse(v.trim());
            date = Number.isNaN(t) ? null : new Date(t);
        }
    } else {
        throw new SchemaError(`custom: ${pointer} is ${typeName(v)}, expected an RFC 3339 string or a Unix epoch`);
    }
    if (date === null)
        throw new SchemaError(`custom: ${pointer} is not an RFC 3339 timestamp or a non-negative Unix epoch`);
    return date;
}
