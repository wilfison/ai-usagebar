export const DEFAULT_TOLERANCE = 5;

export const Pace = Object.freeze({
    AHEAD: 'ahead',
    ON_TRACK: 'on_track',
    UNDER: 'under',
});

export const PaceState = Object.freeze({
    OK: 'ok',
    ESTIMATING: 'estimating',
    LIMIT: 'limit',
    NEUTRAL: 'neutral',
});

// No glyph while there is nothing honest to say: too early in the window,
// already at the cap, or no reset ahead to pace against.
export function paceGlyph(pace, state = PaceState.OK) {
    if (state !== PaceState.OK)
        return '';
    if (pace === Pace.AHEAD)
        return '↑';
    if (pace === Pace.UNDER)
        return '↓';
    return '→';
}

export const PaceVerdict = Object.freeze({
    CALM: 'calm',
    OVER: 'over',
    CRITICAL: 'critical',
});

// Tolerance around the pace line, from upstream: a verdict needs both the
// projection at the reset and the points the bar sits past the marker, since
// early in a long window one percent of use swings the projection a lot.
export const PACE_OVER_PERCENT = 110;
export const PACE_OVER_GAP = 3;
export const PACE_CRITICAL_PERCENT = 130;
export const PACE_CRITICAL_GAP = 5;
export const PACE_CRITICAL_LEFT = 10;
// A burst in the opening stretch of a long window with most of it left is a
// warning, not a run-out: it projects wildly from a few hours of use.
export const PACE_EARLY_ELAPSED = 15;
export const PACE_EARLY_LEFT = 50;

function verdictFor(usagePct, projectedPct, elapsedPct) {
    const gap = usagePct - elapsedPct;
    if (projectedPct > 100 && 100 - usagePct < PACE_CRITICAL_LEFT)
        return PaceVerdict.CRITICAL;
    if (projectedPct > PACE_CRITICAL_PERCENT && gap >= PACE_CRITICAL_GAP) {
        const early = elapsedPct < PACE_EARLY_ELAPSED && 100 - usagePct >= PACE_EARLY_LEFT;
        return early ? PaceVerdict.OVER : PaceVerdict.CRITICAL;
    }
    if (projectedPct > PACE_OVER_PERCENT && gap >= PACE_OVER_GAP)
        return PaceVerdict.OVER;
    return PaceVerdict.CALM;
}

function neutral(now) {
    return {
        elapsedPct: 0,
        ratioPace: Pace.ON_TRACK,
        pointPace: Pace.ON_TRACK,
        delta: 0,
        ratioLabel: 'on track',
        pointLabel: 'on track',
        state: PaceState.NEUTRAL,
        projectedPct: null,
        runsOutAt: null,
        verdict: null,
        now,
    };
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

// The first minutes of a long window say nothing about pace: 1% of it,
// clamped to [60 s, 1 h].
function estimatingThresholdMs(windowMs) {
    return Math.min(HOUR_MS, Math.max(MINUTE_MS, windowMs * 0.01));
}

function paceState(usagePct, remainingMs, windowMs) {
    if (usagePct >= 100)
        return PaceState.LIMIT;
    if (usagePct > 0 && windowMs - remainingMs < estimatingThresholdMs(windowMs))
        return PaceState.ESTIMATING;
    return PaceState.OK;
}

function elapsedPercent(remainingMs, windowMs) {
    const total = Math.trunc(windowMs / 1000);
    const remaining = Math.trunc(remainingMs / 1000);
    return Math.max(0, Math.trunc(((total - remaining) * 100) / total));
}

// Pace by the points between use and elapsed time.
function pointPacing(delta) {
    if (delta > 0)
        return {pointPace: Pace.AHEAD, pointLabel: `${delta}pts ahead`};
    if (delta < 0)
        return {pointPace: Pace.UNDER, pointLabel: `${-delta}pts under`};
    return {pointPace: Pace.ON_TRACK, pointLabel: 'on track'};
}

// Pace by use relative to elapsed time, within `tolerance` percent.
function ratioPacing(usagePct, elapsedPct, tolerance) {
    const dev = elapsedPct > 0 ? Math.trunc((usagePct * 100) / elapsedPct) - 100 : 0;
    if (dev > tolerance)
        return {ratioPace: Pace.AHEAD, ratioLabel: `${Math.min(dev, 999)}% ahead`};
    if (dev < -tolerance)
        return {ratioPace: Pace.UNDER, ratioLabel: `${Math.min(-dev, 999)}% under`};
    return {ratioPace: Pace.ON_TRACK, ratioLabel: 'on track'};
}

// When the cap is hit at the current rate, or null when that is not before the reset.
function runOutDate(usagePct, now, elapsedMs, remainingMs) {
    const leftMs = (100 - usagePct) * elapsedMs / usagePct;
    return leftMs < remainingMs ? new Date(now.getTime() + leftMs) : null;
}

export function calc({usagePct, reset, now, windowMs, tolerance = DEFAULT_TOLERANCE}) {
    if (reset === null || reset === undefined || windowMs < 1000)
        return neutral(now);

    const remainingMs = reset.getTime() - now.getTime();
    // A reset already past is a stale reading: its window is over, so there is
    // no pace left. The cap it shows still stands until a new reading.
    if (remainingMs <= 0)
        return usagePct >= 100 ? {...neutral(now), state: PaceState.LIMIT} : neutral(now);
    const elapsedPct = elapsedPercent(remainingMs, windowMs);
    const delta = usagePct - elapsedPct;
    const state = paceState(usagePct, remainingMs, windowMs);
    // Unrounded: the integer elapsedPct would push early-window rows over a gap edge.
    const elapsedMs = windowMs - remainingMs;
    const projectedPct = elapsedMs > 0 ? usagePct * windowMs / elapsedMs : null;
    const verdict = state === PaceState.OK && projectedPct !== null
        ? verdictFor(usagePct, projectedPct, elapsedMs * 100 / windowMs)
        : null;
    return {
        elapsedPct,
        ...ratioPacing(usagePct, elapsedPct, tolerance),
        ...pointPacing(delta),
        delta,
        state,
        projectedPct,
        runsOutAt: verdict === PaceVerdict.CRITICAL ? runOutDate(usagePct, now, elapsedMs, remainingMs) : null,
        verdict,
        now,
    };
}
