// Shared pieces of the vendors' `placeholders()` and peak-usage reports.
import {calc, paceGlyph} from '../pacing.js';
import {format as formatCountdown} from '../countdown.js';

export const NO_WINDOW = Object.freeze({utilizationPct: 0, resetsAt: null});
export const WINDOW_SUFFIXES = Object.freeze(['pct', 'reset', 'elapsed', 'pace', 'pace_indicator']);
// The cross-vendor session_* / weekly_* keys carry no pace indicator.
export const SHARED_SUFFIXES = Object.freeze(['pct', 'reset', 'elapsed', 'pace']);
export const EMPTY_FIELDS = Object.freeze({pct: '', reset: '', elapsed: '', pace: '', paceIndicator: ''});

// How a window the vendor did not report reads in a label: empty strings, or
// a window at 0% with no reset (`0`, `-`, `0`, no pace), which is also how a
// windowless vendor fills the shared keys. A public choice (saved formats
// render it), so every caller names it.
export const Missing = Object.freeze({BLANK: 'blank', ZERO: 'zero'});

export function checkMissing(missing) {
    if (!Object.values(Missing).includes(missing))
        throw new TypeError(`missing must be one of Missing, got ${missing}`);
}

export function missingFields(missing, now, windowMs = 0) {
    checkMissing(missing);
    return missing === Missing.ZERO ? windowFields(NO_WINDOW, now, windowMs) : EMPTY_FIELDS;
}

// The placeholder strings of one usage window; `calc` is its full pace report.
export function windowFields(win, now, windowMs = win.windowMs) {
    const pace = calc({usagePct: win.utilizationPct, reset: win.resetsAt, now, windowMs});
    return {
        pct: String(win.utilizationPct),
        reset: formatCountdown(win.resetsAt, now),
        elapsed: String(pace.elapsedPct),
        pace: paceGlyph(pace.ratioPace, pace.state),
        paceIndicator: paceGlyph(pace.pointPace, pace.state),
        calc: pace,
    };
}

const FIELD_OF = Object.freeze({
    pct: 'pct', reset: 'reset', elapsed: 'elapsed', pace: 'pace', pace_indicator: 'paceIndicator',
});

export function setWindowPlaceholders(m, prefix, fields, suffixes = WINDOW_SUFFIXES) {
    for (const suffix of suffixes)
        m.set(`${prefix}_${suffix}`, fields[FIELD_OF[suffix]]);
}

// The highest `{percent, resetsAt}`, both null without one. On a tie the last
// to reset wins: two full windows block until then.
export function peakOf(candidates) {
    let peak = {percent: null, resetsAt: null};
    for (const c of candidates) {
        if (peak.percent === null || c.percent > peak.percent || (c.percent === peak.percent && c.resetsAt > peak.resetsAt))
            peak = c;
    }
    return peak;
}

// A notification row's `{windowMs}` when the window has a known length, else
// nothing: only rows with one feed the unused-quota alert.
export function windowOf(w) {
    return w.windowMs > 0 ? {windowMs: w.windowMs} : {};
}
