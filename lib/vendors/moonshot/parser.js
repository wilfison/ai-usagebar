import {Severity, severityFor} from '../../severity.js';
import {clampPct, fakePct} from '../fake.js';
import {formatMoney} from '../../format.js';
import {SchemaError, decodeJsonObject, isObject, keyFingerprint} from '../parse-common.js';
import {encodeSnapshot, decodeSnapshot} from '../snapshot-cache.js';
import {balanceSeverity} from '../deepseek/parser.js';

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
        available: amount(obj.data, 'available_balance'),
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
    return {available: left, voucher: 0, cash: left, currency: 'USD'};
}

// The balance fields shared with lib/balance.js and the DeepSeek scale.
function asBalance(snap) {
    return {balance: snap.available, currency: snap.currency};
}

export function moonshotPeakUsage(snap) {
    return {percent: snap.tank?.pct ?? null, resetsAt: null};
}

// No credit left blocks inference, so it is critical before any tank.
export function moonshotSeverity(snap) {
    if (snap.available <= 0)
        return Severity.CRITICAL;
    return snap.tank ? severityFor(snap.tank.pct) : balanceSeverity(asBalance(snap));
}

export const CACHE_VERSION = 1;

export function snapshotToCacheJson(snap, target) {
    const {tank: _tank, ...rest} = snap;
    return encodeSnapshot({...rest, target}, CACHE_VERSION);
}

export function parseCacheJson(bytesOrText, target) {
    const v = decodeSnapshot(bytesOrText, CACHE_VERSION);
    if (v.target !== target)
        throw new SchemaError('moonshot cache: written for another region or account');
    const n = (x, field) => {
        if (typeof x !== 'number' || !Number.isFinite(x))
            throw new SchemaError(`moonshot cache: ${field} is not a number`);
        return x;
    };
    if (v.currency !== 'USD' && v.currency !== 'CNY')
        throw new SchemaError('moonshot cache: bad currency');
    return {available: n(v.available, 'available'), voucher: n(v.voucher, 'voucher'), cash: n(v.cash, 'cash'), currency: v.currency};
}

export function placeholders(snap, _now) {
    const m = new Map();
    const pct = snap.tank ? String(snap.tank.pct) : '';
    m.set('icon', ICON);
    m.set('vendor_short', VENDOR_SHORT);
    m.set('session_pct', pct || '0');
    m.set('session_reset', '-');
    m.set('weekly_pct', '0');
    m.set('weekly_reset', '-');
    m.set('session_elapsed', '0');
    m.set('weekly_elapsed', '0');
    m.set('plan', 'Moonshot');
    m.set('mns_balance', formatMoney(snap.available, snap.currency));
    m.set('mns_voucher', formatMoney(snap.voucher, snap.currency));
    m.set('mns_cash', formatMoney(snap.cash, snap.currency));
    m.set('mns_pct', pct);
    m.set('currency', snap.currency);
    return m;
}

// A balance has no window to cross.
export function notifyRows(_snap) {
    return [];
}

export function resetCredits(_snap) {
    return [];
}
