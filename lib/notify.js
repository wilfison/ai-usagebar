import {vformat, localDateHm} from './format.js';
import {format as formatCountdown, resetClock} from './countdown.js';
import {unusedQuota} from './unused-quota.js';
import {uniqueKeys} from './trend.js';
import {isObject, parseJsonObject} from './json.js';
import {moodFor} from './mood.js';

// The cache sidecar holding the dedupe state (parseState / serializeState).
export const NOTIFIED_FILE = '.notified';
export const STATE_VERSION = 2;
export const HYSTERESIS_PCT = 7;
export const CREDIT_WARNING_MS = 48 * 3600 * 1000;
// Vendors jitter the reset instant between fetches and rolling windows slide
// it forward; a real new window moves it by at least its length.
export const RESET_MOVE_TOLERANCE_MS = 90 * 60 * 1000;

export const Urgency = Object.freeze({
    NORMAL: 'normal',
    CRITICAL: 'critical',
});

function emptyState() {
    return {version: STATE_VERSION, entries: {}};
}

// Anything but our own version (the old three-line text, a corrupt file)
// counts as nothing notified: never pinned silent, never stuck re-firing.
export function parseState(text) {
    const obj = parseJsonObject(text);
    if (obj?.version !== STATE_VERSION || !isObject(obj.entries))
        return emptyState();
    return {version: STATE_VERSION, entries: {...obj.entries}};
}

export function serializeState(state) {
    return JSON.stringify(state);
}

function ms(date) {
    return date instanceof Date ? date.getTime() : null;
}

// A new window: the reset moved later by more than the tolerance, or one
// appeared where none was reported.
function resetMovedLater(current, recorded) {
    if (current === null)
        return false;
    return recorded === null || recorded === undefined || current - recorded > RESET_MOVE_TOLERANCE_MS;
}

// The same window reported again: follow its latest reset so a sliding
// window's drift is measured fetch to fetch, never against the first one.
function latestReset(current, recorded) {
    if (current === null)
        return recorded;
    return recorded === null || recorded === undefined || current > recorded ? current : recorded;
}

function thresholdNotification(vendor, row, now, _) {
    // Translators: "Claude: Session at 97%": the vendor, the usage window, then the percentage.
    const title = vformat(_('%s: %s at %d%%'), vendor, row.label, row.percent);
    let body = vformat(_('%d%% of the %s used'), row.percent, row.label);
    if (row.resetsAt)
        // Translators: appended to the body: " · resets 2h 05m (16:00)"; the
        // date comes before the time when it is another day.
        body += vformat(_(' · resets %s (%s)'), formatCountdown(row.resetsAt, now, _), resetClock(row.resetsAt, now));
    return {title, body, urgency: row.percent >= 100 ? Urgency.CRITICAL : Urgency.NORMAL, mood: moodFor(row.percent)};
}

function creditNotification(vendor, credit, now, _) {
    return {
        // Translators: "Claude: reset credit expires Oct 22 16:00".
        title: vformat(_('%s: reset credit expires %s'), vendor, localDateHm(credit.expiresAt)),
        // Translators: "Full reset: redeem within 1d 4h (16:00)".
        body: vformat(_('%s: redeem within %s (%s)'), credit.title || _('Reset credit'),
            formatCountdown(credit.expiresAt, now, _), resetClock(credit.expiresAt, now)),
        urgency: Urgency.NORMAL,
    };
}

function unusedNotification(vendor, result, now, _) {
    const {row, unusedPct} = result;
    return {
        // Translators: "Claude: weekly quota will reset unused".
        title: vformat(_('%s: weekly quota will reset unused'), vendor),
        // Translators: "62% projected unused, resets in 18h (Fri 14:00)".
        body: vformat(_('%d%% projected unused, resets in %s (%s)'), Math.round(unusedPct),
            formatCountdown(row.resetsAt, now, _), localDateHm(row.resetsAt)),
        urgency: Urgency.NORMAL,
        mood: moodFor(row.percent),
    };
}

// The unused-quota alert (lib/unused-quota.js) fires once per weekly window:
// its entry keeps the reset and is replaced only when the window moves on.
// Keyed per vendor, not per row: the binding row can change mid-week.
function decideUnused({vendor, rows, unusedAlert, trend, now, entries, fired, _}) {
    if (!unusedAlert?.enabled)
        return;
    const result = unusedQuota({rows, trend, now, percent: unusedAlert.percent, hours: unusedAlert.hours});
    if (!result?.urgent)
        return;
    const key = `${vendor}::unused`;
    const resetMs = ms(result.row.resetsAt);
    const record = entries[key];
    if (record && !resetMovedLater(resetMs, record.resetAt)) {
        entries[key] = {...record, resetAt: latestReset(resetMs, record.resetAt)};
        return;
    }
    fired.push(unusedNotification(vendor, result, now, _));
    entries[key] = {notifiedAt: now.getTime(), resetAt: resetMs};
}

// Pure: which notifications one fresh refresh raises, and the state to
// persist before any of them is delivered. A key fires once per crossing and
// re-arms when usage drops below threshold - 7 (to 0% for thresholds of 7 or
// less) or the window resets more than RESET_MOVE_TOLERANCE_MS later.
// `unusedAlert` ({enabled, percent, hours}) and `trend` feed the unused-quota
// alert; without them it stays off.
export function decide({vendor, rows, credits, threshold, previous, now, unusedAlert = null, trend = null, _ = (s) => s}) {
    const entries = {...previous?.entries ?? {}};
    const fired = [];
    const nowMs = now.getTime();
    // Exclusive, and never below 1, so 0% always re-arms.
    const rearmBelow = Math.max(1, threshold - HYSTERESIS_PCT);

    // Twin keys get their own entry, or one row would re-arm the other's.
    for (const row of uniqueKeys(rows)) {
        const key = `${vendor}::${row.key}`;
        const resetMs = ms(row.resetsAt);
        if (row.percent < rearmBelow) {
            delete entries[key];
            continue;
        }
        const record = entries[key];
        // Followed inside the hysteresis band too: measured against the
        // first alert, a sliding reset would add up to a new window.
        if (record && !resetMovedLater(resetMs, record.resetAt)) {
            entries[key] = {...record, resetAt: latestReset(resetMs, record.resetAt)};
            continue;
        }
        if (row.percent >= threshold) {
            fired.push(thresholdNotification(vendor, row, now, _));
            entries[key] = {notifiedAt: nowMs, resetAt: resetMs};
        } else {
            // A new window re-arms at once, even inside the hysteresis band:
            // the reading that crosses next may not state its reset.
            delete entries[key];
        }
    }

    for (const credit of credits) {
        const expiresMs = ms(credit.expiresAt);
        if (expiresMs === null)
            continue;
        const remaining = expiresMs - nowMs;
        if (remaining <= 0 || remaining > CREDIT_WARNING_MS)
            continue;
        const key = `${vendor}::credit::${credit.expiresAt.toISOString()}`;
        if (key in entries)
            continue;
        fired.push(creditNotification(vendor, credit, now, _));
        entries[key] = {notifiedAt: nowMs, resetAt: null};
    }

    decideUnused({vendor, rows, unusedAlert, trend, now, entries, fired, _});

    return {fired, state: {version: STATE_VERSION, entries}};
}
