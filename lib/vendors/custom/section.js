import {formatWithClock} from '../../countdown.js';
import {vformat, formatDecimal, formatMoney} from '../../format.js';
import {closingRows, windowRow} from '../section-common.js';
import {metricPace} from './readings.js';

const ICON_METRIC = 'utilities-system-monitor-symbolic';
const ICON_TEXT = 'dialog-information-symbolic';

// An optional `currency` turns a figure into money, formatted like the
// built-in vendors' money rows.
function figure(n, currency) {
    return currency ? formatMoney(n, currency) : formatDecimal(n);
}

// "12 of 100", "$12.50 of $60.00": a used + limit metric's amount.
export function amountText(amount, _ = s => s) {
    // Translators: "12 of 100": the used amount of a limit; both may be money.
    return vformat(_('%s of %s'), figure(amount.used, amount.currency), figure(amount.limit, amount.currency));
}

function metricRow(metric, ctx) {
    const {now, _} = ctx;
    const pace = metricPace(metric, now);
    const footnote = metric.amount ? amountText(metric.amount, _) : '';
    const subtitle = [footnote, formatWithClock(metric.resetsAt, now, _)].filter(Boolean).join(' · ');
    return windowRow({...ctx, icon: ICON_METRIC, title: metric.label, pct: metric.pct, resetsAt: metric.resetsAt, pace, subtitle});
}

function textValue({value, currency}) {
    return typeof value === 'number' ? figure(value, currency) : value;
}

// Labels and values come from the user's mapping and API, already sanitized;
// they are data, so they stay outside `_()`.
export function buildSection(snapshot, meta, ctx) {
    const {_} = ctx;
    const rows = snapshot.metrics.map(m => metricRow(m, ctx));
    for (const t of snapshot.texts)
        rows.push({kind: 'text', icon: ICON_TEXT, text: `${t.label}: ${textValue(t)}`, tone: 'fg'});

    rows.push(...closingRows(meta, ctx));

    const title = snapshot.plan || snapshot.name || _('Custom provider');
    return {title, plan: snapshot.plan, rows};
}
