import {Severity, severityFor} from '../../severity.js';
import {clampPct, fakePct} from '../fake.js';
import {formatMoney} from '../../format.js';
import {SchemaError, decodeJsonObject} from '../parse-common.js';
import {targetedCodec} from '../snapshot-cache.js';
import {balanceSeverity, finiteField, sharedBalancePlaceholders} from '../balance-common.js';

export {SchemaError};

export const ICON = '󰧑';
export const VENDOR_SHORT = 'dsk';

function parseAmount(s, field) {
    const text = typeof s === 'string' ? s.trim() : '';
    const n = Number(text);
    if (text === '' || !Number.isFinite(n))
        throw new SchemaError(`deepseek balance '${field}' is not numeric: ${JSON.stringify(s ?? null)}`);
    return n;
}

function decodeObject(bytesOrText, what) {
    return decodeJsonObject(bytesOrText, `deepseek ${what}`);
}

function checkCurrency(currency) {
    // The severity thresholds exist only for USD and CNY; any other currency
    // would be read on the USD scale.
    if (currency !== 'USD' && currency !== 'CNY')
        throw new SchemaError(`deepseek: unsupported balance currency ${JSON.stringify(currency ?? null)}`);
    return currency;
}

// The currency a `deepseek-currency` choice asks for; null lets the parser pick.
export function selectedCurrency(preference) {
    return {usd: 'USD', cny: 'CNY'}[preference] ?? null;
}

// With a currency chosen, only that balance is read: an account without it
// is an error, never converted or swapped for the other one.
export function parseBalance(bytesOrText, preference = 'auto') {
    const obj = decodeObject(bytesOrText, 'balance response');

    const infos = Array.isArray(obj.balance_infos) ? obj.balance_infos : [];
    const of = code => {
        const [first, ...rest] = infos.filter(b => b && b.currency === code);
        if (rest.length > 0)
            throw new SchemaError(`deepseek: response carried duplicate ${code} balances`);
        return first;
    };
    const selected = selectedCurrency(preference);
    const info = selected ? of(selected) : of('USD') ?? of('CNY') ?? infos[0] ?? {};
    if (!info)
        throw new SchemaError(`deepseek: response had no ${selected} balance`);

    const currency = checkCurrency(info.currency);

    return {
        isAvailable: obj.is_available === true,
        balance: parseAmount(info.total_balance, 'total_balance'),
        granted: parseAmount(info.granted_balance, 'granted_balance'),
        toppedUp: parseAmount(info.topped_up_balance, 'topped_up_balance'),
        currency,
        selectedCurrency: selected,
    };
}

// Dev-only synthetic snapshot at a fixed percentage (AI_USAGEBAR_FAKE_PCT
// and its per-kind AI_USAGEBAR_FAKE_PCT_<KIND> overrides).
// DeepSeek has no usage percentage, so pct is read as the share of a nominal
// $100 balance already consumed: higher pct leaves less balance (worse severity).
export function fakeSnapshot(pct) {
    const remaining = 100 - clampPct(fakePct(pct, 'credits'));
    return {
        isAvailable: true,
        balance: remaining,
        granted: remaining,
        toppedUp: 0,
        currency: 'USD',
        selectedCurrency: null,
    };
}

// Balance-only vendor: no percentage unless the user set a tank.
export function peakUsage(snap) {
    return {percent: snap.tank?.pct ?? null, resetsAt: null};
}

export function severity(snap) {
    if (!snap.isAvailable)
        return Severity.CRITICAL;
    return snap.tank ? severityFor(snap.tank.pct) : balanceSeverity(snap);
}

// Bound to the account (and endpoint) it was fetched for; carries the
// currency choice it was read under.
export const CACHE_VERSION = 3;

// A corrupt cache throws rather than coining a zero balance.
function validCache(v) {
    const n = finiteField('deepseek');
    const currency = checkCurrency(v.currency);
    const selected = (v.selectedCurrency ?? null) === null ? null : checkCurrency(v.selectedCurrency);
    if (selected !== null && selected !== currency)
        throw new SchemaError('deepseek cache has a different currency than selected');
    return {
        isAvailable: v.isAvailable === true,
        balance: n(v.balance, 'balance'),
        granted: n(v.granted, 'granted'),
        toppedUp: n(v.toppedUp, 'toppedUp'),
        currency,
        selectedCurrency: selected,
    };
}

export const codec = targetedCodec(CACHE_VERSION, validCache);

export function placeholders(snap, _ctx) {
    const m = new Map();
    m.set('icon', ICON);
    m.set('vendor_short', VENDOR_SHORT);
    sharedBalancePlaceholders(m, {sessionPct: snap.tank ? String(snap.tank.pct) : '0', plan: 'DeepSeek'});

    m.set('ds_balance', formatMoney(snap.balance, snap.currency));
    m.set('ds_granted', formatMoney(snap.granted, snap.currency));
    m.set('ds_topped_up', formatMoney(snap.toppedUp, snap.currency));
    m.set('ds_pct', snap.tank ? String(snap.tank.pct) : '');
    m.set('ds_available', snap.isAvailable ? 'up' : 'down');
    m.set('currency', snap.currency);

    return m;
}

// A balance has no percentage to cross, so DeepSeek raises no notification.
export function notifyRows(_snap, _ctx) {
    return [];
}
