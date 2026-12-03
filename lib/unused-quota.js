// Will a weekly quota reset with much of it unused? A port of the `urgent`
// figure of upstream src/recommendation.rs (rank_with_recent_hours), one
// window per vendor and weekly windows only. Pure: the trend is injected.
import {RESET_MOVE_TOLERANCE_MS} from './notify.js';

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
export const RECENT_HOURS = 3;
const MAX_GAP_MS = 30 * 60 * 1000;
const MIN_UNUSED_PCT = 5;
const MAX_RECENT_WEIGHT = 0.75;

const isWeekly = windowMs => Math.abs(windowMs - WEEK_MS) <= DAY_MS;
const ms = d => (d instanceof Date ? d.getTime() : null);

// The weekly window that binds what can still be spent: the most used one,
// then the earliest reset, then the first listed.
export function pickWeekly(rows, now) {
    const nowMs = now.getTime();
    let best = null;
    for (const row of rows) {
        const reset = ms(row.resetsAt);
        if (!(row.windowMs > 0) || !isWeekly(row.windowMs) || reset === null || reset <= nowMs ||
            typeof row.percent !== 'number' || !Number.isFinite(row.percent))
            continue;
        if (best === null || row.percent > best.percent ||
            (row.percent === best.percent && reset < ms(best.resetsAt)))
            best = row;
    }
    return best;
}

// %/h over the last RECENT_HOURS from the row's trend series plus the current
// reading, or null. The chain restarts on a drop (a reset or correction) or a
// gap over 30 min, and must cover at least 30 min. Returns {rate, hours}.
export function recentRate(series, row, now) {
    const nowMs = now.getTime();
    const reset = ms(row.resetsAt);
    if (!series || reset === null || series.reset === null || Math.abs(series.reset - reset) > RESET_MOVE_TOLERANCE_MS)
        return null;
    const since = nowMs - RECENT_HOURS * HOUR_MS;
    const points = series.points.filter(p => p.at >= since && p.at < nowMs);
    points.push({at: nowMs, pct: row.percent});
    let chain = [];
    for (const p of points) {
        const last = chain[chain.length - 1];
        if (last && (p.pct < last.pct || p.at - last.at > MAX_GAP_MS))
            chain = [];
        chain.push(p);
    }
    const first = chain[0];
    if (nowMs - first.at < MAX_GAP_MS)
        return null;
    const hours = (nowMs - first.at) / HOUR_MS;
    return {rate: (row.percent - first.pct) / hours, hours};
}

// The projected unused share at the reset of the binding weekly window, and
// whether it is urgent: reset within `hours` and at least `percent` unused.
// `trend` is lib/trend.js's ({series: Map}) or null.
export function unusedQuota({rows, trend = null, now, percent, hours}) {
    const row = pickWeekly(rows, now);
    // An untouched week (0%) is a vendor not in use, not quota about to be
    // lost: upstream ranks it, this alert stays quiet.
    if (!row || row.percent >= 100 || row.percent <= 0)
        return null;
    const nowMs = now.getTime();
    const remainingMs = ms(row.resetsAt) - nowMs;
    const remainingH = remainingMs / HOUR_MS;
    const used = row.percent;
    // The first hours of a cycle are averaged over a whole day.
    const elapsedMs = Math.max(0, row.windowMs - remainingMs);
    const cycle = used / (Math.max(elapsedMs, DAY_MS) / HOUR_MS);
    const recent = recentRate(trend?.series?.get(String(row.key)) ?? null, row, now);
    const weight = recent ? Math.min(recent.hours / RECENT_HOURS * MAX_RECENT_WEIGHT, MAX_RECENT_WEIGHT) : 0;
    const blended = recent ? recent.rate * weight + cycle * (1 - weight) : cycle;
    // The recent pace speaks for the next day, the cycle average for the rest.
    const near = Math.min(remainingH, 24);
    const consumed = blended * near + cycle * (remainingH - near);
    const left = 100 - used;
    const unused = Math.max(0, Math.min(left, left - consumed));
    const urgent = remainingMs <= hours * HOUR_MS && unused >= Math.max(percent, MIN_UNUSED_PCT);
    return {row, unusedPct: unused, remainingMs, urgent};
}
