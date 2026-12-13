// What the panel label, the notifications and the severity read from a snapshot.
import {resetsAvailableText} from '../../format.js';
import {extraPercent, formatExtraAmount} from './present.js';
import {SESSION_MS, WEEKLY_MS} from '../parse-common.js';
import {windowFields, setWindowPlaceholders, NO_WINDOW, EMPTY_FIELDS, peakOf} from '../placeholder-common.js';

// Peak utilization and the resets_at of the window that produced it.
export function peakUsage(snapshot) {
    const windows = [snapshot.session, snapshot.weekly, snapshot.sonnet, ...(snapshot.scoped ?? [])].filter(Boolean);
    const peak = peakOf(windows.map(w => ({percent: w.utilizationPct, resetsAt: w.resetsAt})));
    // Extra usage only counts once a window is capped; it is a monthly credit
    // limit, with no reset window.
    if (snapshot.extra && windows.some(w => w.utilizationPct >= 100)) {
        const p = extraPercent(snapshot.extra);
        if (p > peak.percent)
            return {percent: p, resetsAt: null};
    }
    return peak;
}

const PACE_LABEL_SUFFIXES = ['pace_pct', 'pace_pts', 'pace_delta', 'pace_abs_delta'];

function emptyWindowPlaceholders(m, prefix) {
    for (const suffix of PACE_LABEL_SUFFIXES)
        m.set(`${prefix}_${suffix}`, '');
}

// A missing window reads as 0%, no reset, and a neutral pace.
function windowPlaceholders(m, prefix, win, windowMs, now) {
    const f = windowFields(win ?? NO_WINDOW, now, windowMs);
    setWindowPlaceholders(m, prefix, f);
    m.set(`${prefix}_pace_pct`, f.calc.ratioLabel);
    m.set(`${prefix}_pace_pts`, f.calc.pointLabel);
    m.set(`${prefix}_pace_delta`, String(f.calc.delta));
    m.set(`${prefix}_pace_abs_delta`, String(Math.abs(f.calc.delta)));
}

export function resetsAvailable(snapshot) {
    return (snapshot.resets ?? []).reduce((n, r) => n + r.resetsLeft, 0);
}

export function placeholders(snapshot, ctx) {
    const {now, ngettext} = ctx;
    const m = new Map();
    m.set('plan', snapshot.plan);

    // Ultra has no five-hour window: its placeholders are blank, not 0%.
    if (snapshot.session) {
        windowPlaceholders(m, 'session', snapshot.session, SESSION_MS, now);
    } else {
        setWindowPlaceholders(m, 'session', EMPTY_FIELDS);
        emptyWindowPlaceholders(m, 'session');
    }
    windowPlaceholders(m, 'weekly', snapshot.weekly, WEEKLY_MS, now);
    windowPlaceholders(m, 'sonnet', snapshot.sonnet, WEEKLY_MS, now);
    // The first model-scoped weekly window (Fable).
    const scoped = snapshot.scoped?.[0];
    m.set('scoped_model', scoped?.label ?? '');
    windowPlaceholders(m, 'scoped', scoped, WEEKLY_MS, now);

    const extra = snapshot.extra;
    m.set('extra_spent', extra ? formatExtraAmount(extra, extra.spentCents) : '');
    let extraLimit = '';
    if (extra)
        extraLimit = extra.limitCents === null ? '-' : formatExtraAmount(extra, extra.limitCents);
    m.set('extra_limit', extraLimit);
    m.set('extra_pct', snapshot.extra ? String(extraPercent(snapshot.extra)) : '0');

    const resets = resetsAvailable(snapshot);
    m.set('resets_available', String(resets));
    m.set('resets', resetsAvailableText(resets, ngettext));

    return m;
}

// One notification row per usage window; labels match the popup titles.
export function notifyRows(snapshot, ctx) {
    const {_} = ctx;
    const rows = [];
    if (snapshot.session)
        rows.push({key: 'session', label: _('Session'), percent: snapshot.session.utilizationPct, resetsAt: snapshot.session.resetsAt, windowMs: SESSION_MS});
    rows.push({key: 'weekly', label: _('Weekly'), percent: snapshot.weekly.utilizationPct, resetsAt: snapshot.weekly.resetsAt, windowMs: WEEKLY_MS});
    if (snapshot.sonnet)
        rows.push({key: 'sonnet', label: _('Sonnet only'), percent: snapshot.sonnet.utilizationPct, resetsAt: snapshot.sonnet.resetsAt, windowMs: WEEKLY_MS});
    for (const sw of snapshot.scoped ?? [])
        rows.push({key: `scoped:${sw.label}`, label: sw.label, percent: sw.utilizationPct, resetsAt: sw.resetsAt, windowMs: WEEKLY_MS});
    return rows;
}

export function resetCredits(snapshot) {
    return (snapshot.resets ?? []).map(r => ({title: r.label, expiresAt: r.endsAt}));
}
