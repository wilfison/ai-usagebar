import {sanitizeUntrusted} from '../../format.js';
import {fakeKindWindow} from '../fake.js';
import {targetedCodec} from '../snapshot-cache.js';
import {SchemaError, isObject, isFiniteNumber, decodeJson, decodeJsonObject, SESSION_MS, WEEKLY_MS} from '../parse-common.js';
import {Missing} from '../placeholder-common.js';
import {windowNotifyRows, windowPeak, windowPlaceholders} from '../window-common.js';
import {WINDOWS} from './windows.js';

export {SchemaError, WEEKLY_MS};

export const ICON = '󰚩';
export const VENDOR_SHORT = 'kmi';
export const WINDOW_MS = SESSION_MS;

// Integer percentage with round + saturation at 100. JS integers are exact far
// beyond any real quota, so plain Number math suffices.
export function pct(used, limit) {
    if (!(limit > 0))
        return 0;
    return Math.min(100, Math.round((used * 100) / limit));
}

// A count field may be an integer or a numeric string; absent → null, anything
// non-integer / negative / non-numeric is schema drift.
function parseCount(v, name) {
    if (v === undefined || v === null)
        return null;
    if (typeof v === 'number') {
        if (Number.isInteger(v) && v >= 0)
            return v;
    } else if (typeof v === 'string' && /^\d+$/.test(v.trim())) {
        return Number(v.trim());
    }
    throw new SchemaError(`kimi: invalid numeric value for ${name}`);
}

// A readable form of the raw membership enum, used only when /me gave no tier
// name; deliberately not a level→tier table, which Kimi does not publish.
export function humanizeLevel(level) {
    const trimmed = level.trim();
    const body = trimmed.startsWith('LEVEL_') ? trimmed.slice('LEVEL_'.length) : trimmed;
    if (body === '')
        return trimmed;
    return body.split('_')
        .filter(w => w !== '')
        .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
}

// `/coding/v1/me` also carries email, phone and nickname; only the tier name is read.
export function planLabelFromMe(bytesOrText) {
    try {
        const name = decodeJson(bytesOrText, 'kimi /me')?.user_level_name;
        return typeof name === 'string' && name.trim() !== '' ? sanitizeUntrusted(name.trim(), 64) : null;
    } catch (_) {
        return null;
    }
}

function monthlyPct(ratio) {
    if (!isFiniteNumber(ratio) || ratio < 0 || ratio > 1)
        throw new SchemaError(`kimi: limit_month_total used_ratio out of range: ${ratio}`);
    return Math.round(ratio * 100);
}

function parseReset(block) {
    const s = block.resetTime ?? block.resetAt ?? block.reset_at ?? block.reset_time;
    if (s === undefined || s === null || s === '')
        return null;
    if (typeof s !== 'string')
        throw new SchemaError('kimi: resetTime must be a string');
    const t = Date.parse(s);
    if (Number.isNaN(t))
        throw new SchemaError(`kimi: unparseable resetTime: ${s}`);
    return new Date(t);
}

function extractBlock(block) {
    if (!isObject(block))
        throw new SchemaError('kimi: usage block is not an object');

    const limit = parseCount(block.limit, 'limit');
    if (limit === null)
        throw new SchemaError('kimi: missing limit in usage block');
    const remaining = parseCount(block.remaining, 'remaining');
    const used = parseCount(block.used, 'used') ?? (remaining === null ? null : Math.max(0, limit - remaining));
    if (used === null)
        throw new SchemaError('kimi: usage block is missing both used and remaining');

    return {limit, used, remaining: remaining ?? Math.max(0, limit - used), resetAt: parseReset(block)};
}

// A counted block as the shared window shape, plus its counts for the label.
function toWindow({used, limit, remaining, resetAt}, windowMs) {
    return {utilizationPct: pct(used, limit), resetsAt: resetAt, windowMs, used, limit, remaining};
}

// Kimi documents the rolling window as 300 minutes. Accept only the equivalent
// spellings used by protobuf/JSON gateways, not arbitrary duration units.
function isFiveHourWindow(window) {
    if (!isObject(window))
        return false;
    const unit = window.timeUnit ?? window.time_unit;
    return (window.duration === 300 && ['TIME_UNIT_MINUTE', 'MINUTE', 'MINUTES'].includes(unit))
        || (window.duration === 5 && ['TIME_UNIT_HOUR', 'HOUR', 'HOURS'].includes(unit));
}

export function parseUsage(bytesOrText) {
    const obj = decodeJsonObject(bytesOrText, 'kimi usage response');

    const level = obj.user?.membership?.level;
    const plan = typeof level === 'string' && level.trim() !== '' ? humanizeLevel(sanitizeUntrusted(level, 64)) : null;

    // `limits` is absent/null for accounts with no rolling quota: no 5h window.
    // Once present, a recognized 5h window is required: silently treating an
    // unfamiliar advertised window as zero usage would mask schema drift.
    let window = null;
    const limits = Array.isArray(obj.limits) ? obj.limits : [];
    if (limits.length > 0) {
        let detail = null;
        for (const l of limits) {
            if (isObject(l) && isFiveHourWindow(l.window)
                && l.detail !== undefined && l.detail !== null) {
                detail = l.detail;
                break;
            }
        }
        if (detail === null)
            throw new SchemaError('kimi: missing recognized 5h usage window');
        // A zero limit is a window the account does not have.
        const block = extractBlock(detail);
        window = block.limit > 0 ? toWindow(block, WINDOW_MS) : null;
    }

    // Legacy shape: weekly counters in `usage` (a `usages` map beside it is
    // ignored). Newer shape: only the monthly pool ratio, no weekly bucket.
    if (obj.usage !== undefined && obj.usage !== null)
        return {plan, weekly: toWindow(extractBlock(obj.usage), WEEKLY_MS), monthly: null, window};

    const month = obj.usages?.limit_month_total;
    if (!isObject(month))
        throw new SchemaError('kimi: missing top-level usage block');
    // The monthly pool resets from the order date: no fixed length to pace.
    const monthly = {utilizationPct: monthlyPct(month.used_ratio), resetsAt: parseReset(month), windowMs: null};
    return {plan, weekly: null, monthly, window};
}

// Dev-only synthetic snapshot at a fixed percentage (AI_USAGEBAR_FAKE_PCT
// and its per-kind AI_USAGEBAR_FAKE_PCT_<KIND> overrides).
export function fakeSnapshot(pctVal, now = new Date()) {
    const counted = win => ({...win, used: win.utilizationPct, limit: 100, remaining: 100 - win.utilizationPct});
    return {
        plan: 'Kimi (fake)',
        weekly: counted(fakeKindWindow(pctVal, 'weekly', WEEKLY_MS, now)),
        monthly: null,
        // The 5h window is Kimi's session.
        window: counted(fakeKindWindow(pctVal, 'session', WINDOW_MS, now)),
    };
}

// A window at 0% still counts: its reset is the one shown.
export function peakUsage(snapshot) {
    return windowPeak(WINDOWS, snapshot);
}

export function placeholders(snapshot, ctx) {
    const m = new Map();
    const plan = snapshot.plan ?? '';
    m.set('plan', plan);
    m.set('kimi_plan', plan);
    // An absent window renders empty, never an invented 0%.
    windowPlaceholders(m, WINDOWS, snapshot, ctx, {prefix: 'kimi', missing: Missing.BLANK});
    for (const key of ['window', 'weekly']) {
        for (const count of ['used', 'limit', 'remaining'])
            m.set(`kimi_${key}_${count}`, String(snapshot[key]?.[count] ?? ''));
    }
    return m;
}

export function notifyRows(snapshot, ctx) {
    return windowNotifyRows(WINDOWS, snapshot, ctx);
}

// Bound to the account (and endpoint) it was fetched for.
export const CACHE_VERSION = 4;

export const codec = targetedCodec(CACHE_VERSION);
