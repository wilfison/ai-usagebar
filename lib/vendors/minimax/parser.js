// MiniMax Token Plan quota, GET /v1/token_plan/remains. A port of upstream
// src/minimax/types.rs, whose four traps are: (1) the API answers HTTP 200
// even on failure, the status is base_resp.status_code; (2) percentages are
// what REMAINS; (3) each row carries its own window bounds (general rolls
// every 5h, video every 24h); (4) timestamps are epoch milliseconds.
import {fakeKindWindow} from '../fake.js';
import {targetedCodec} from '../snapshot-cache.js';
import {SchemaError, isObject, decodeJsonObject, SESSION_MS, WEEKLY_MS} from '../parse-common.js';
import {windowNotifyRows, windowPeak, windowPlaceholders} from '../window-common.js';
import {Missing} from '../placeholder-common.js';
import {WINDOWS} from './windows.js';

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

export function fakeSnapshot(pct, now = new Date()) {
    return {
        plan: `${PLAN_LABEL} (fake)`,
        session: fakeKindWindow(pct, 'session', SESSION_MS, now),
        weekly: fakeKindWindow(pct, 'weekly', WEEKLY_MS, now),
        videoSession: null,
        videoWeekly: null,
    };
}

// The general windows only; one at 0% never wins.
export function peakUsage(snapshot) {
    return windowPeak(WINDOWS.filter(w => w.shared), snapshot, {skipZero: true});
}

export function placeholders(snapshot, ctx) {
    const m = new Map();
    m.set('icon', ICON);
    m.set('vendor_short', VENDOR_SHORT);
    m.set('plan', snapshot.plan);
    // An absent window is blank under its own name, 0% under the shared keys.
    windowPlaceholders(m, WINDOWS, snapshot, ctx, {prefix: 'mnx', missing: Missing.BLANK, sharedMissing: Missing.ZERO});
    return m;
}

// Windows with a reset, so the notification threshold applies to them.
export function notifyRows(snapshot, ctx) {
    return windowNotifyRows(WINDOWS, snapshot, ctx, {needsReset: true});
}

export const CACHE_VERSION = 1;

function cachedWindow(w, what) {
    if (w === null || w === undefined)
        return null;
    if (!isObject(w) || !Number.isFinite(w.utilizationPct) || !(w.windowMs > 0) ||
        !(w.resetsAt === null || w.resetsAt instanceof Date))
        throw new SchemaError(`minimax cache: bad ${what} window`);
    return {utilizationPct: w.utilizationPct, resetsAt: w.resetsAt, windowMs: w.windowMs};
}

function validCache(v) {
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

export const codec = targetedCodec(CACHE_VERSION, validCache);
