// Mistral billing: monthly API and Vibe Code budgets. A port of upstream
// src/mistral/types.rs. The subscription read is optional: it names the
// plan and backs up the pay-as-you-go flags.
import {format as formatCountdown} from '../../countdown.js';
import {formatMoney, sanitizeUntrusted} from '../../format.js';
import {fakePct} from '../fake.js';
import {encodeSnapshot, decodeSnapshot} from '../snapshot-cache.js';
import {SchemaError, isObject, decodeJsonObject} from '../parse-common.js';
import {peakOf} from '../placeholder-common.js';

export {SchemaError};

export const ICON = 'mis';
export const VENDOR_SHORT = 'mis';
export const BASE_URL = 'https://api.mistral.ai/v1';
export const BUDGET_URL = `${BASE_URL}/billing/budget`;
export const SUBSCRIPTION_URL = `${BASE_URL}/billing/subscription`;
export const DEFAULT_CURRENCY = 'USD';

const CURRENCY = /^[A-Z]{3}$/u;
// RFC 3339: a date, a time and an explicit offset.
const RFC3339 = /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/u;

function nonNegative(v, what) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0)
        throw new SchemaError(`Mistral budget ${what} is not a non-negative finite number`);
    return v;
}

function resetOf(raw) {
    if (raw === undefined || raw === null)
        return null;
    const t = typeof raw === 'string' && RFC3339.test(raw.trim()) ? Date.parse(raw.trim()) : NaN;
    if (Number.isNaN(t))
        throw new SchemaError('Mistral budget reset is not RFC 3339');
    return new Date(t);
}

function currencyOf(detail) {
    const c = detail.currency ?? DEFAULT_CURRENCY;
    if (typeof c !== 'string' || !CURRENCY.test(c))
        throw new SchemaError(`Mistral budget currency ${JSON.stringify(c)} is not a 3-letter uppercase code`);
    return c;
}

// A calendar month has no fixed length: no pace, so no windowMs.
function windowOf(detail) {
    const pct = nonNegative(detail.usage_percentage, 'percentage');
    nonNegative(detail.initial_budget, 'allowance');
    return {utilizationPct: Math.round(Math.min(100, pct)), resetsAt: resetOf(detail.reset_at), windowMs: null};
}

// The subscription, or null when it is missing or malformed.
export function parseSubscription(bytesOrText) {
    try {
        const obj = decodeJsonObject(bytesOrText, 'mistral subscription');
        if (typeof obj.plan_name !== 'string')
            return null;
        return {planName: obj.plan_name, paygEnabled: obj.payg_enabled === true, vibePaygEnabled: obj.vibe_payg_enabled === true};
    } catch (_) {
        return null;
    }
}

export function parseBudget(bytesOrText, subscription = null) {
    const obj = decodeJsonObject(bytesOrText, 'mistral budget');
    if (!isObject(obj.vibe_budget))
        throw new SchemaError('Mistral budget carried no vibe_budget');
    const apiDetail = isObject(obj.api_budget) ? obj.api_budget : null;
    const vibeDetail = obj.vibe_budget;
    const api = apiDetail ? windowOf(apiDetail) : null;
    const vibe = windowOf(vibeDetail);
    const currency = currencyOf(vibeDetail);
    if (apiDetail && currencyOf(apiDetail) !== currency)
        throw new SchemaError('Mistral budgets report different currencies');
    const plan = subscription?.planName ? sanitizeUntrusted(subscription.planName, 64) : '';
    return {
        plan: plan || null,
        api,
        vibe,
        apiBudget: apiDetail ? apiDetail.initial_budget : null,
        vibeBudget: vibeDetail.initial_budget,
        currency,
        apiPayg: apiDetail?.payg_enabled === true || (api !== null && subscription?.paygEnabled === true),
        vibePayg: vibeDetail.payg_enabled === true || subscription?.vibePaygEnabled === true,
    };
}

// FNV-1a of the key: the cache target never holds the key itself.
export function targetKey(url, apiKey) {
    let h = 0x811c9dc5;
    for (const ch of String(apiKey)) {
        h ^= ch.codePointAt(0);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return `${url}|key:${h.toString(16).padStart(8, '0')}`;
}

export function fakeSnapshot(pct, now = new Date()) {
    const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const win = kind => ({utilizationPct: Math.round(fakePct(pct, kind)), resetsAt: reset, windowMs: null});
    return {plan: 'Pro (fake)', api: win('session'), vibe: win('weekly'), apiBudget: 15, vibeBudget: 150, currency: 'USD', apiPayg: false, vibePayg: false};
}

export function mistralPeakUsage(snapshot) {
    return peakOf([snapshot.api, snapshot.vibe]
        .filter(w => w && w.utilizationPct > 0)
        .map(w => ({percent: w.utilizationPct, resetsAt: w.resetsAt})));
}

export function placeholders(snapshot, now) {
    const m = new Map();
    const pct = w => (w ? String(w.utilizationPct) : '');
    const reset = w => (w ? formatCountdown(w.resetsAt, now) : '');
    m.set('icon', ICON);
    m.set('vendor_short', VENDOR_SHORT);
    m.set('plan', snapshot.plan ?? 'Mistral');
    // The API budget is the primary window, Vibe Code the second one.
    m.set('session_pct', pct(snapshot.api));
    m.set('session_reset', reset(snapshot.api));
    m.set('session_elapsed', '0');
    m.set('session_pace', '');
    m.set('weekly_pct', pct(snapshot.vibe));
    m.set('weekly_reset', reset(snapshot.vibe));
    m.set('weekly_elapsed', '0');
    m.set('weekly_pace', '');
    m.set('mis_api_pct', pct(snapshot.api));
    m.set('mis_api_reset', reset(snapshot.api));
    m.set('mis_vibe_pct', pct(snapshot.vibe));
    m.set('mis_vibe_reset', reset(snapshot.vibe));
    m.set('mis_api_budget', snapshot.apiBudget === null ? '' : formatMoney(snapshot.apiBudget, snapshot.currency));
    m.set('mis_vibe_budget', formatMoney(snapshot.vibeBudget, snapshot.currency));
    m.set('mis_payg', snapshot.apiPayg || snapshot.vibePayg ? 'on' : 'off');
    m.set('mis_plan', snapshot.plan ?? '');
    m.set('currency', snapshot.currency);
    return m;
}

export function budgetLabels(_ = (s) => s) {
    return {api: _('API budget'), vibe: _('Vibe Code budget')};
}

export function notifyRows(snapshot, _ = (s) => s) {
    const labels = budgetLabels(_);
    return [['api', snapshot.api], ['vibe', snapshot.vibe]]
        .filter(([, w]) => w)
        .map(([key, w]) => ({key, label: labels[key], percent: w.utilizationPct, resetsAt: w.resetsAt}));
}

export function resetCredits(_snapshot) {
    return [];
}

export const CACHE_VERSION = 1;

export function snapshotToCacheJson(snapshot, target) {
    return encodeSnapshot({...snapshot, target}, CACHE_VERSION);
}

function cachedWindow(w) {
    if (w === null || w === undefined)
        return null;
    if (!isObject(w) || !Number.isFinite(w.utilizationPct) || !(w.resetsAt === null || w.resetsAt instanceof Date))
        throw new SchemaError('mistral cache: bad window');
    return {utilizationPct: w.utilizationPct, resetsAt: w.resetsAt, windowMs: null};
}

export function parseCacheJson(bytesOrText, target) {
    const v = decodeSnapshot(bytesOrText, CACHE_VERSION);
    if (v.target !== target)
        throw new SchemaError('mistral cache: written for another key');
    const vibe = cachedWindow(v.vibe);
    if (!vibe || !Number.isFinite(v.vibeBudget) || typeof v.currency !== 'string' || !CURRENCY.test(v.currency))
        throw new SchemaError('mistral cache: missing vibe budget');
    return {
        plan: typeof v.plan === 'string' ? v.plan : null,
        api: cachedWindow(v.api),
        vibe,
        apiBudget: Number.isFinite(v.apiBudget) ? v.apiBudget : null,
        vibeBudget: v.vibeBudget,
        currency: v.currency,
        apiPayg: v.apiPayg === true,
        vibePayg: v.vibePayg === true,
    };
}
