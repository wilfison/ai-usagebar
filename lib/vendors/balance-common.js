// Shared by the vendors that report money left instead of usage windows.
import {formatMoney} from '../format.js';
import {Severity, severityColor} from '../severity.js';
import {SchemaError} from './parse-common.js';
import {closingRows, tankRow} from './section-common.js';

const ICON_BALANCE = 'utilities-system-monitor-symbolic';

// The money-left scale (USD, or CNY scaled).
export function balanceSeverity(snap) {
    const [tCritical, tHigh, tMid] = snap.currency === 'CNY' ? [7, 35, 140] : [1, 5, 20];
    if (snap.balance < tCritical)
        return Severity.CRITICAL;
    if (snap.balance < tHigh)
        return Severity.HIGH;
    if (snap.balance < tMid)
        return Severity.MID;
    return Severity.LOW;
}

// A cached number, or a throw: a corrupt cache never coins a zero balance.
export function finiteField(vendor) {
    return (x, field) => {
        if (typeof x !== 'number' || !Number.isFinite(x))
            throw new SchemaError(`${vendor} cache: ${field} is not a number`);
        return x;
    };
}

// The cross-vendor session_* / weekly_* keys of a vendor with no window.
export function sharedBalancePlaceholders(m, {sessionPct = '0', weeklyPct = '0', plan}) {
    m.set('session_pct', sessionPct);
    m.set('session_reset', '-');
    m.set('weekly_pct', weeklyPct);
    m.set('weekly_reset', '-');
    m.set('session_elapsed', '0');
    m.set('weekly_elapsed', '0');
    m.set('session_pace', '');
    m.set('weekly_pace', '');
    m.set('plan', plan);
}

// The card of a `{balance, currency, tank?}` snapshot: the balance gauge, the
// tank bar when one is set, then the vendor's own `status` text row.
export function balanceSection({title, snapshot, severity, subLine, status = null}, meta, ctx) {
    const {theme, _} = ctx;
    const money = x => formatMoney(x, snapshot.currency);
    const color = severityColor(severity, theme);
    const rows = [{
        kind: 'gauge',
        icon: ICON_BALANCE,
        title: _('Balance'),
        pct: null, // no bar: a raw balance, not a utilization %
        value: money(snapshot.balance),
        subLine,
        color,
    }];
    if (snapshot.tank)
        rows.push(tankRow(snapshot.balance, snapshot.tank, money, color, _));
    if (status)
        rows.push({kind: 'text', tone: 'dim', ...status});
    rows.push(...closingRows(meta, ctx));
    return {title, plan: title, rows};
}
