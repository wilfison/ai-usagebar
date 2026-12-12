// The popup's trend line: which samples of a history (lib/trend.js) each window
// row draws, and their path. Pure.
import {newWindow, resetMs, uniqueKeys, SPARK_POINTS} from './trend.js';

export const MIN_POINTS = 3;

// The last SPARK_POINTS percents of a row's series, or null below MIN_POINTS.
export function trendPoints(trend, row) {
    const entry = trend?.series.get(String(row.key));
    if (!entry || entry.points.length < MIN_POINTS || newWindow(resetMs(row.resetsAt), entry.reset))
        return null;
    return entry.points.slice(-SPARK_POINTS).map(p => p.pct);
}

// The sparkline of `values` as [x, y] points in a `width` by `height` area,
// scaled to their own range with a 1px inset; a flat series sits at mid height.
export function sparkPath(values, width, height) {
    const min = Math.min(...values);
    const span = Math.max(...values) - min;
    const last = Math.max(1, values.length - 1);
    return values.map((v, i) => [
        1 + (i / last) * (width - 2),
        span === 0 ? height / 2 : height - 1 - ((v - min) / span) * (height - 2),
    ]);
}

// Puts `trend` on each window row whose title is a notify row's label (the
// two share their wording and order). A repeated label (a vendor-named
// scoped window) pairs the nth window with the nth notify row of that label.
// Rows are modified in place.
export function attachTrends(modelRows, notifyRows, trend) {
    if (!trend)
        return modelRows;
    const byLabel = new Map();
    for (const r of uniqueKeys(notifyRows)) {
        if (!byLabel.has(r.label))
            byLabel.set(r.label, []);
        byLabel.get(r.label).push(r);
    }
    for (const row of modelRows) {
        if (row.kind !== 'window')
            continue;
        const source = byLabel.get(row.title)?.shift();
        const points = source ? trendPoints(trend, source) : null;
        if (points)
            row.trend = points;
    }
    return modelRows;
}
