import {fakeKindWindow} from '../fake.js';
import {formatDecimal, sanitizeUntrusted, checkedResetTitle} from '../../format.js';
import {targetedCodec} from '../snapshot-cache.js';
import {besideMainLimit, checkCollection} from './limits.js';
import {
    SchemaError, isObject, isFiniteNumber, decodeJsonObject, parseInstant, capitalize, SESSION_MS, WEEKLY_MS,
} from '../parse-common.js';

export {SchemaError, SESSION_MS, WEEKLY_MS};

export const ICON = '󱢆';
export const VENDOR_SHORT = 'gpt';

// A number, from a number or a numeric string.
function lenientNumber(v) {
    return typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
}

function intLenient(v) {
    const n = lenientNumber(v);
    if (!isFiniteNumber(n))
        return 0;
    return Math.trunc(n);
}

function optInt(v) {
    if (!isFiniteNumber(v))
        return null;
    return Math.trunc(v);
}

const NUMERIC_STRING = /^-?\d+(\.\d+)?$/;

// A count of Codex credits, not dollars: at most two decimals, no symbol.
export function creditCount(v) {
    if (isFiniteNumber(v))
        return formatDecimal(v);
    if (typeof v !== 'string')
        return '';
    const trimmed = v.trim();
    const n = Number(trimmed);
    return NUMERIC_STRING.test(trimmed) && Number.isFinite(n) ? formatDecimal(n) : sanitizeUntrusted(v, 64);
}

function rangeFromArray(v) {
    if (!Array.isArray(v) || v.length === 0)
        return null;
    if (v.length === 1)
        return [v[0], v[0]];
    return [v[0], v[1]];
}

function usedPercent(v) {
    const n = lenientNumber(v);
    if (!isFiniteNumber(n) || n < 0 || n > 101)
        throw new SchemaError(`usage response: used_percent ${JSON.stringify(v)} outside 0..=100`);
    return Math.min(100, Math.round(n));
}

// `reset_at`, else `reset_after_seconds` from the reading's `now`.
function resetDeadline(absolute, relative, now) {
    const at = optInt(absolute);
    if (at !== null)
        return new Date(at * 1000);
    const after = optInt(relative);
    return after === null ? null : new Date(now.getTime() + after * 1000);
}

function toWindow(w, defaultMs, now) {
    const lws = intLenient(w.limit_window_seconds);
    const windowMs = lws > 0 ? lws * 1000 : defaultMs;
    return {utilizationPct: usedPercent(w.used_percent), resetsAt: resetDeadline(w.reset_at, w.reset_after_seconds, now), windowMs};
}

// A Business account's own spending cap (`spend_control.individual_limit`):
// a share and a reset, no window length (null `windowMs`: never paced). Past
// 100 is an overage, shown as 100; a negative share is a shape change. Beside
// another reading (a window, code review, a named limit) a bad cap is dropped
// instead: it never costs them. Alone it is the reading, so the shape change
// surfaces.
function individualLimit(spend, now, hasReading) {
    try {
        return readIndividualLimit(spend, now);
    } catch (e) {
        if (hasReading && e instanceof SchemaError)
            return null;
        throw e;
    }
}

function readIndividualLimit(spend, now) {
    const limit = isObject(spend) ? spend.individual_limit : null;
    if (!isObject(limit) || limit.used_percent === null || limit.used_percent === undefined)
        return null;
    const n = lenientNumber(limit.used_percent);
    if (!isFiniteNumber(n) || n < 0)
        throw new SchemaError(`usage response: spending limit used_percent ${JSON.stringify(limit.used_percent)} is not a share of 0 or more`);
    return {utilizationPct: Math.min(100, Math.round(n)), resetsAt: resetDeadline(limit.reset_at, limit.reset_after_seconds, now), windowMs: null};
}

// Wire position is not semantic: OpenAI has sent the 7d window alone in
// `primary_window` (openai/codex#32707), so the duration decides first.
function windowKind(w, fallback) {
    const lws = intLenient(w.limit_window_seconds);
    if (lws === SESSION_MS / 1000)
        return 'session';
    if (lws === WEEKLY_MS / 1000)
        return 'weekly';
    return fallback;
}

function classifyRateLimit(rl, now) {
    const out = {session: null, weekly: null};
    for (const [w, fallback] of [[rl.primary_window, 'session'], [rl.secondary_window, 'weekly']]) {
        if (!isObject(w))
            continue;
        const kind = windowKind(w, fallback);
        if (out[kind] !== null) {
            throw new SchemaError(`duplicate OpenAI ${kind === 'session' ? '5h' : '7d'} window with ` +
                `limit_window_seconds=${w.limit_window_seconds}; expected at most one 5h and one 7d window`);
        }
        out[kind] = toWindow(w, kind === 'session' ? SESSION_MS : WEEKLY_MS, now);
    }
    return out;
}

// Only an available credit is one still held; the redemption `id` is never read.
function availableCredits(list) {
    checkCollection(list, 'rate_limit_reset_credits.credits', false);
    return (list ?? [])
        .filter(c => isObject(c) && c.status === 'available')
        .map(c => ({title: checkedResetTitle(c.title), expiresAt: parseInstant(c.expires_at)}));
}

// `credits` only ever arrives from the separate reset-credits call, so it is
// routinely empty while the count is not. An absent block is null: a stated
// zero ("none available") is a different answer from no answer.
function parseResetBlock(block) {
    if (!isObject(block))
        return null;
    return {available: Math.max(0, intLenient(block.available_count)), credits: availableCredits(block.credits)};
}

export function parseResetCredits(bytesOrText) {
    return availableCredits(decodeJsonObject(bytesOrText, 'reset credits response').credits);
}

// The count always stays the usage endpoint's: it is the response the rest
// of the snapshot is consistent with.
export function mergeResetCredits(snapshot, credits) {
    return {...snapshot, resetCredits: {available: snapshot.resetCredits.available, credits}};
}

export function parseUsage(bytesOrText, planHint) {
    const obj = decodeJsonObject(bytesOrText, 'usage response');

    const now = new Date();
    const planType = (typeof obj.plan_type === 'string' && obj.plan_type) || planHint || 'Unknown';
    const plan = `ChatGPT ${capitalize(sanitizeUntrusted(planType, 64))}`;

    const {session, weekly} = classifyRateLimit(isObject(obj.rate_limit) ? obj.rate_limit : {}, now);

    let codeReview = null;
    const crl = obj.code_review_rate_limit;
    if (isObject(crl) && isObject(crl.primary_window))
        codeReview = toWindow(crl.primary_window, WEEKLY_MS, now);

    const resetCredits = parseResetBlock(obj.rate_limit_reset_credits);

    let credits = null;
    const c = obj.credits;
    if (isObject(c)) {
        credits = {
            balance: creditCount(c.balance),
            hasCredits: c.has_credits === true,
            unlimited: c.unlimited === true,
            approxLocalMessages: rangeFromArray(c.approx_local_messages),
            approxCloudMessages: rangeFromArray(c.approx_cloud_messages),
        };
    }

    const beside = besideMainLimit(obj, rl => classifyRateLimit(rl, now));
    const hasReading = Boolean(session || weekly || codeReview || beside.additionalLimits.length);
    const spendLimit = individualLimit(obj.spend_control, now, hasReading);
    return {plan, session, weekly, codeReview, spendLimit, ...beside, credits, resetCredits};
}

// Dev-only synthetic snapshot at a fixed percentage (AI_USAGEBAR_FAKE_PCT
// and its per-kind AI_USAGEBAR_FAKE_PCT_<KIND> overrides).
export function fakeSnapshot(pct, now = new Date()) {
    return {
        plan: 'ChatGPT Plus (fake)',
        session: fakeKindWindow(pct, 'session', SESSION_MS, now),
        weekly: fakeKindWindow(pct, 'weekly', WEEKLY_MS, now),
        codeReview: fakeKindWindow(pct, 'code_review', WEEKLY_MS, now),
        spendLimit: {...fakeKindWindow(pct, 'spend', WEEKLY_MS, now), windowMs: null},
        additionalLimits: [],
        unavailableModels: [],
        credits: null,
        resetCredits: {
            available: 2,
            credits: [
                {title: 'Full reset (fake)', expiresAt: new Date(now.getTime() + WEEKLY_MS)},
                {title: null, expiresAt: null},
            ],
        },
    };
}

// Bound to the account (lib/oauth/identity.js), never to a token.
export const CACHE_VERSION = 6;

export const codec = targetedCodec(CACHE_VERSION);
