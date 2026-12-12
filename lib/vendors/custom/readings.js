// What the panel label, the notifications and the popup rows read from a snapshot.
import {calc, paceGlyph} from '../../pacing.js';
import {format as formatCountdown} from '../../countdown.js';
import {peakOf, setWindowPlaceholders, EMPTY_FIELDS, SHARED_SUFFIXES} from '../placeholder-common.js';
import {VENDOR_SHORT} from './parser.js';

export function peakUsage(snapshot) {
    return peakOf(snapshot.metrics.map(m => ({percent: m.pct, resetsAt: m.resetsAt})), {percent: null, resetsAt: null});
}

export function placeholders(snapshot, ctx) {
    const {now} = ctx;
    const m = new Map();
    const plan = snapshot.plan ?? '';
    m.set('vendor_short', shortCode(snapshot.name).toLowerCase());
    m.set('plan', plan);
    m.set('custom_plan', plan);

    // The first two metrics are the shared session_* / weekly_*; one the
    // mapping lacks reads blank, like an unreported window.
    for (const alias of ['session', 'weekly'])
        setWindowPlaceholders(m, alias, EMPTY_FIELDS, SHARED_SUFFIXES);
    snapshot.metrics.forEach((metric, i) => {
        const reset = formatCountdown(metric.resetsAt, now);
        m.set(`custom_${i}_pct`, String(metric.pct));
        m.set(`custom_${i}_reset`, reset);
        const alias = ['session', 'weekly'][i];
        if (alias) {
            const pace = metricPace(metric, now);
            m.set(`${alias}_pct`, String(metric.pct));
            m.set(`${alias}_reset`, reset);
            m.set(`${alias}_elapsed`, String(pace?.elapsedPct ?? 0));
            m.set(`${alias}_pace`, pace ? paceGlyph(pace.ratioPace, pace.state) : '');
        }
    });
    return m;
}

// Pace needs both an absolute reset and the window length to measure against.
export function metricPace(metric, now) {
    if (metric.resetsAt === null || metric.windowMs === null)
        return null;
    return calc({usagePct: metric.pct, reset: metric.resetsAt, now, windowMs: metric.windowMs});
}

// The panel badge for a user-named provider: its first three ASCII letters,
// accents folded ("Café Pro" → "CAF"), or CST when it has none.
export function shortCode(name) {
    const letters = String(name ?? '')
        .normalize('NFD')
        .replace(/[^A-Za-z]/gu, '')
        .toUpperCase();
    return letters.slice(0, 3) || VENDOR_SHORT.toUpperCase();
}

export function notifyRows(snapshot, _ctx) {
    return snapshot.metrics.map(m => ({key: `metric:${m.label}`, label: m.label, percent: m.pct, resetsAt: m.resetsAt}));
}
