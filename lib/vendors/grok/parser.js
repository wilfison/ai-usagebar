import {severityFor} from '../../severity.js';
import {clampPct, fakePct} from '../fake.js';
import {formatMoney} from '../../format.js';
import {SchemaError, decodeJsonObject, keyTarget} from '../parse-common.js';
import {targetedCodec} from '../snapshot-cache.js';
import {balanceSeverity, finiteField, sharedBalancePlaceholders} from '../balance-common.js';

export {SchemaError};

export const ICON = '󰇷';
export const VENDOR_SHORT = 'grk';

// `total.val` is a string of USD cents in an inverted ledger: a top-up is
// negative, so the money left is its opposite.
export function parseBalance(bytesOrText) {
    const obj = decodeJsonObject(bytesOrText, 'grok balance response');
    const val = typeof obj.total?.val === 'string' ? obj.total.val.trim() : '';
    const cents = Number(val);
    if (val === '' || !Number.isFinite(cents))
        throw new SchemaError(`grok: 'total.val' is not numeric: ${JSON.stringify(obj.total?.val ?? null)}`);
    // Subtracted, not negated: an empty ledger is 0, not -0.
    return {balance: 0 - cents / 100, currency: 'USD'};
}

// The team and key a cached figure belongs to. Only a fingerprint of the key
// is stored.
export function targetKey(baseUrl, teamId, apiKey) {
    return keyTarget(`${baseUrl}|team:${teamId || 'auto'}`, apiKey);
}

// Dev-only: pct is the consumed share of a nominal $100 balance.
export function fakeSnapshot(pct) {
    return {balance: 100 - clampPct(fakePct(pct, 'credits')), currency: 'USD'};
}

export function peakUsage(snap) {
    return {percent: snap.tank?.pct ?? null, resetsAt: null};
}

export function severity(snap) {
    return snap.tank ? severityFor(snap.tank.pct) : balanceSeverity(snap);
}

export const CACHE_VERSION = 1;

// Names each field it keeps, so a tank never comes back from a cache.
function validCache(v) {
    return {balance: finiteField('grok')(v.balance, 'balance'), currency: 'USD'};
}

export const codec = targetedCodec(CACHE_VERSION, validCache);

export function placeholders(snap, _ctx) {
    const m = new Map();
    const pct = snap.tank ? String(snap.tank.pct) : '';
    sharedBalancePlaceholders(m, {sessionPct: pct || '0', plan: 'Grok'});
    m.set('grok_balance', formatMoney(snap.balance, snap.currency));
    m.set('grok_pct', pct);
    m.set('currency', snap.currency);
    return m;
}

// A balance has no window to cross.
export function notifyRows(_snap, _ctx) {
    return [];
}
