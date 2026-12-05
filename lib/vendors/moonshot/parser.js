import {Severity, severityFor} from '../../severity.js';
import {clampPct, fakePct} from '../fake.js';
import {formatMoney} from '../../format.js';
import {SchemaError, decodeJsonObject, isObject} from '../parse-common.js';
import {keyFingerprint} from '../../key-fingerprint.js';
import {targetedCodec} from '../snapshot-cache.js';
import {balanceSeverity, finiteField, sharedBalancePlaceholders} from '../balance-common.js';

export {SchemaError};

// The upstream bar icon of this vendor is its short code.
export const ICON = 'msh';
export const VENDOR_SHORT = 'msh';

export const REGIONS = Object.freeze({
    global: {base: 'https://api.moonshot.ai', currency: 'USD'},
    cn: {base: 'https://api.moonshot.cn', currency: 'CNY'},
});

export function regionOf(region) {
    return REGIONS[region] ?? REGIONS.global;
}

function amount(data, field) {
    const v = data[field];
    if (typeof v !== 'number' || !Number.isFinite(v))
        throw new SchemaError(`moonshot: '${field}' is not a finite number: ${JSON.stringify(v ?? null)}`);
    return v;
}

// The API answers HTTP 200 even on failure; `status` and `code` say which.
export function parseBalance(bytesOrText, currency) {
    const obj = decodeJsonObject(bytesOrText, 'moonshot balance response');
    if (obj.status !== true || obj.code !== 0)
        throw new SchemaError(`moonshot: API reported failure (code ${JSON.stringify(obj.code ?? null)}, status ${JSON.stringify(obj.status ?? null)})`);
    if (!isObject(obj.data))
        throw new SchemaError('moonshot: missing data');
    return {
        balance: amount(obj.data, 'available_balance'),
        voucher: amount(obj.data, 'voucher_balance'),
        // Cash can be a debt (negative).
        cash: amount(obj.data, 'cash_balance'),
        currency,
    };
}

// The account and region a cached figure belongs to: .ai reports USD and
// .cn CNY, so a cache of the other region or key is never shown. Only a
// fingerprint of the key is stored.
export function targetKey(balanceUrl, currency, apiKey) {
    return `${balanceUrl}|${currency}|key:${keyFingerprint(apiKey)}`;
}

// Dev-only: pct is the consumed share of a nominal 100 balance.
export function fakeSnapshot(pct) {
    const left = 100 - clampPct(fakePct(pct, 'credits'));
    return {balance: left, voucher: 0, cash: left, currency: 'USD'};
}

export function peakUsage(snap) {
    return {percent: snap.tank?.pct ?? null, resetsAt: null};
}

// No credit left blocks inference, so it is critical before any tank.
export function severity(snap) {
    if (snap.balance <= 0)
        return Severity.CRITICAL;
    return snap.tank ? severityFor(snap.tank.pct) : balanceSeverity(snap);
}

export const CACHE_VERSION = 2;

function validCache(v) {
    const n = finiteField('moonshot');
    if (v.currency !== 'USD' && v.currency !== 'CNY')
        throw new SchemaError('moonshot cache: bad currency');
    return {balance: n(v.balance, 'balance'), voucher: n(v.voucher, 'voucher'), cash: n(v.cash, 'cash'), currency: v.currency};
}

const targeted = targetedCodec(CACHE_VERSION, validCache);

// The tank is a display setting: never stored.
export const codec = Object.freeze({
    encode: ({tank: _tank, ...rest}, target) => targeted.encode(rest, target),
    decode: targeted.decode,
});

export function placeholders(snap, _ctx) {
    const m = new Map();
    const pct = snap.tank ? String(snap.tank.pct) : '';
    m.set('icon', ICON);
    m.set('vendor_short', VENDOR_SHORT);
    sharedBalancePlaceholders(m, {sessionPct: pct || '0', plan: 'Moonshot'});
    m.set('mns_balance', formatMoney(snap.balance, snap.currency));
    m.set('mns_voucher', formatMoney(snap.voucher, snap.currency));
    m.set('mns_cash', formatMoney(snap.cash, snap.currency));
    m.set('mns_pct', pct);
    m.set('currency', snap.currency);
    return m;
}

// A balance has no window to cross.
export function notifyRows(_snap, _ctx) {
    return [];
}
