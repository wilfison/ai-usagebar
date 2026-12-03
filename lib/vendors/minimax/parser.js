// MiniMax Token Plan quota, GET /v1/token_plan/remains. A port of upstream
// src/minimax/types.rs, whose four traps are: (1) the API answers HTTP 200
// even on failure, the status is base_resp.status_code; (2) percentages are
// what REMAINS; (3) each row carries its own window bounds (general rolls
// every 5h, video every 24h); (4) timestamps are epoch milliseconds.
import {fakeKindWindow} from '../fake.js';
import {encodeSnapshot, decodeSnapshot} from '../snapshot-cache.js';
import {SchemaError, isObject, decodeJsonObject, SESSION_MS, WEEKLY_MS} from '../parse-common.js';
import {windowFields, setWindowPlaceholders, peakOf, NO_WINDOW, SHARED_SUFFIXES, windowOf} from '../placeholder-common.js';

export {SchemaError};

export const ICON = 'mmx';
export const VENDOR_SHORT = 'mmx';
export const PLAN_LABEL = 'MiniMax Token Plan';
export const INTERVAL_FALLBACK_MS = SESSION_MS;
export const WEEKLY_FALLBACK_MS = WEEKLY_MS;

const BUCKET_GENERAL = 'general';
const BUCKET_VIDEO = 'video';

export const REGIONS = Object.freeze({
    global: 'https://api.minimax.io',
    cn: 'https://api.minimaxi.com',
});

export function remainsUrl(region) {
    return `${REGIONS[region] ?? REGIONS.global}/v1/token_plan/remains`;
}

// 1004: no key; 2049: a key not valid for this instance (a global key on
// the CN host and vice versa). Both are a rejected credential.
export function isAuthFailure(statusCode) {
    return statusCode === 1004 || statusCode === 2049;
}

// The envelope's status code, or null when the body is not an envelope.
export function envelopeStatus(bytesOrText) {
    try {
        const code = decodeJsonObject(bytesOrText, 'minimax').base_resp?.status_code;
        return Number.isInteger(code) ? code : null;
    } catch (_) {
        return null;
    }
}

function int(row, field) {
    const v = row[field];
    if (!Number.isInteger(v))
        throw new SchemaError(`minimax: '${field}' is not an integer`);
    return v;
}

export function consumedPct(remaining) {
    return 100 - Math.max(0, Math.min(100, remaining));
}

// Non-positive means unreported, not 1970.
function atMillis(ms) {
    return ms > 0 ? new Date(ms) : null;
}

// Never zero: the pace math divides by it.
function span(startMs, endMs, fallback) {
    const d = endMs - startMs;
    return d > 0 ? d : fallback;
}

function intervalWindow(row) {
    return {
        utilizationPct: consumedPct(int(row, 'current_interval_remaining_percent')),
        resetsAt: atMillis(int(row, 'end_time')),
        windowMs: span(int(row, 'start_time'), int(row, 'end_time'), INTERVAL_FALLBACK_MS),
    };
}

function weeklyWindow(row) {
    return {
        utilizationPct: consumedPct(int(row, 'current_weekly_remaining_percent')),
        resetsAt: atMillis(int(row, 'weekly_end_time')),
        windowMs: span(int(row, 'weekly_start_time'), int(row, 'weekly_end_time'), WEEKLY_FALLBACK_MS),
    };
}

export function parseRemains(bytesOrText) {
    const obj = decodeJsonObject(bytesOrText, 'minimax remains response');
    const code = obj.base_resp?.status_code;
    if (!isObject(obj.base_resp) || !Number.isInteger(code))
        throw new SchemaError('minimax: missing base_resp.status_code');
    // status_msg is arbitrary upstream text: only the code is reported.
    if (code !== 0)
        throw new SchemaError(`minimax: API reported failure (status_code ${code})`);
    const rows = Array.isArray(obj.model_remains) ? obj.model_remains.filter(isObject) : [];
    const general = rows.find(r => r.model_name === BUCKET_GENERAL) ?? rows.find(r => r.model_name !== BUCKET_VIDEO);
    if (!general)
        throw new SchemaError('minimax: response carried no usable model bucket');
    const video = rows.find(r => r.model_name === BUCKET_VIDEO) ?? null;
    return {
        plan: PLAN_LABEL,
        session: intervalWindow(general),
        weekly: weeklyWindow(general),
        videoSession: video ? intervalWindow(video) : null,
        videoWeekly: video ? weeklyWindow(video) : null,
    };
}

// FNV-1a: a fingerprint of the key, never the key itself, for the cache target.
export function keyFingerprint(key) {
    let h = 0x811c9dc5;
    for (const ch of String(key)) {
        h ^= ch.codePointAt(0);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}

// The account and instance a cached figure belongs to.
export function targetKey(url, apiKey) {
    return `${url}|key:${keyFingerprint(apiKey)}`;
}

export function fakeSnapshot(pct, now = new Date()) {
    return {
        plan: `${PLAN_LABEL} (fake)`,
        session: fakeKindWindow(pct, 'session', SESSION_MS, now),
        weekly: fakeKindWindow(pct, 'weekly', WEEKLY_MS, now),
        videoSession: null,
        videoWeekly: null,
    };
}

const WINDOWS = Object.freeze([
    ['session', 'session'],
    ['weekly', 'weekly'],
    ['videoSession', 'video'],
    ['videoWeekly', 'video_weekly'],
]);

export function minimaxPeakUsage(snapshot) {
    return peakOf([snapshot.session, snapshot.weekly]
        .filter(w => w && w.utilizationPct > 0)
        .map(w => ({percent: w.utilizationPct, resetsAt: w.resetsAt})));
}

const EMPTY = Object.freeze({pct: '', reset: '', elapsed: '', pace: '', paceIndicator: ''});

export function placeholders(snapshot, now) {
    const m = new Map();
    m.set('icon', ICON);
    m.set('vendor_short', VENDOR_SHORT);
    m.set('plan', snapshot.plan);
    for (const [field, name] of WINDOWS) {
        const w = snapshot[field];
        setWindowPlaceholders(m, `mnx_${name}`, w ? windowFields(w, now) : EMPTY);
    }
    setWindowPlaceholders(m, 'session', windowFields(snapshot.session ?? NO_WINDOW, now, snapshot.session?.windowMs ?? SESSION_MS), SHARED_SUFFIXES);
    setWindowPlaceholders(m, 'weekly', windowFields(snapshot.weekly ?? NO_WINDOW, now, snapshot.weekly?.windowMs ?? WEEKLY_MS), SHARED_SUFFIXES);
    return m;
}

export function windowLabels(_ = (s) => s) {
    return {
        session: _('Session'),
        weekly: _('Weekly'),
        videoSession: _('Video'),
        videoWeekly: _('Video weekly'),
    };
}

// Windows with a reset, so the notification threshold applies to them.
export function notifyRows(snapshot, _ = (s) => s) {
    const labels = windowLabels(_);
    return WINDOWS.map(([field]) => [field, snapshot[field]])
        .filter(([, w]) => w && w.resetsAt)
        .map(([field, w]) => ({key: field, label: labels[field], percent: w.utilizationPct, resetsAt: w.resetsAt, ...windowOf(w)}));
}

export function resetCredits(_snapshot) {
    return [];
}

export const CACHE_VERSION = 1;

export function snapshotToCacheJson(snapshot, target) {
    return encodeSnapshot({...snapshot, target}, CACHE_VERSION);
}

function cachedWindow(w, what) {
    if (w === null || w === undefined)
        return null;
    if (!isObject(w) || !Number.isFinite(w.utilizationPct) || !(w.windowMs > 0) ||
        !(w.resetsAt === null || w.resetsAt instanceof Date))
        throw new SchemaError(`minimax cache: bad ${what} window`);
    return {utilizationPct: w.utilizationPct, resetsAt: w.resetsAt, windowMs: w.windowMs};
}

export function parseCacheJson(bytesOrText, target) {
    const v = decodeSnapshot(bytesOrText, CACHE_VERSION);
    if (v.target !== target)
        throw new SchemaError('minimax cache: written for another instance or key');
    const session = cachedWindow(v.session, 'session');
    const weekly = cachedWindow(v.weekly, 'weekly');
    if (!session || !weekly)
        throw new SchemaError('minimax cache: missing general windows');
    return {
        plan: typeof v.plan === 'string' ? v.plan : PLAN_LABEL,
        session,
        weekly,
        videoSession: cachedWindow(v.videoSession, 'video'),
        videoWeekly: cachedWindow(v.videoWeekly, 'video weekly'),
    };
}
