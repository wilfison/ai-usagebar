// The cache holds the projected snapshot, never a raw response body: only
// fields a renderer reads reach disk, so a field a vendor adds later (an
// email, an account id) cannot quietly start living in ~/.cache.

import {SchemaError, isObject, decodeJson} from './parse-common.js';

const DATE_KEY = '$date';

export function encodeSnapshot(snapshot, cacheVersion) {
    return JSON.stringify({cacheVersion, snapshot}, function (key, value) {
        const raw = this[key];
        return raw instanceof Date ? {[DATE_KEY]: raw.getTime()} : value;
    });
}

function reviveDate(_key, value) {
    if (isObject(value) && Object.keys(value).length === 1 && Number.isFinite(value[DATE_KEY]))
        return new Date(value[DATE_KEY]);
    return value;
}

// Anything without our exact version (an older format, a raw body cached by
// a previous release) throws, so the caller treats it as corrupt and refetches.
export function decodeSnapshot(bytesOrText, cacheVersion) {
    const obj = decodeJson(bytesOrText, 'cache', {reviver: reviveDate});
    if (!isObject(obj) || obj.cacheVersion !== cacheVersion)
        throw new SchemaError(`cache: expected cacheVersion ${cacheVersion}`);
    if (!isObject(obj.snapshot))
        throw new SchemaError('cache: missing snapshot');
    return obj.snapshot;
}

// A snapshot tied to a target: the endpoint, region or key fingerprint it was
// fetched for. A cache written for another target throws like a corrupt one,
// so it is neither served fresh nor used as a stale fallback.
export function encodeTargeted(snapshot, cacheVersion, target) {
    return encodeSnapshot({...snapshot, target}, cacheVersion);
}

export function decodeTargeted(bytesOrText, cacheVersion, target) {
    const {target: cached, ...snapshot} = decodeSnapshot(bytesOrText, cacheVersion);
    if (cached !== target)
        throw new SchemaError('cache: written for another target');
    return snapshot;
}

// A usage window read back from the cache, null when the snapshot had none;
// a broken one throws, named by `what`, so the cache counts as corrupt. A null
// `windowMs` is a window of no fixed length.
export function cachedWindow(w, what) {
    if (w === null || w === undefined)
        return null;
    if (!isObject(w) || !Number.isFinite(w.utilizationPct) || !(w.resetsAt === null || w.resetsAt instanceof Date) ||
        !(w.windowMs === null || w.windowMs > 0))
        throw new SchemaError(`cache: bad ${what} window`);
    return {utilizationPct: w.utilizationPct, resetsAt: w.resetsAt, windowMs: w.windowMs};
}

// A vendor's cache codec; `validate` checks (and rebuilds) what was read.
export function targetedCodec(cacheVersion, validate = s => s) {
    return Object.freeze({
        encode: (snapshot, target) => encodeTargeted(snapshot, cacheVersion, target),
        decode: (bytesOrText, target) => validate(decodeTargeted(bytesOrText, cacheVersion, target)),
    });
}
