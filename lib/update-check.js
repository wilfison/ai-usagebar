import {vformat} from './format.js';
import {parseJsonObject} from './json.js';
import {Urgency} from './notify.js';

export const RELEASES_API_URL = 'https://api.github.com/repos/wilfison/ai-usagebar/releases/latest';
export const RELEASES_PAGE_URL = 'https://github.com/wilfison/ai-usagebar/releases/latest';
export const STATE_VERSION = 1;
export const CHECK_INTERVAL_MS = 24 * 3600 * 1000;
export const RETRY_INTERVAL_MS = 3600 * 1000;

const VERSION_RE = /^v?(\d{1,9}(?:\.\d{1,9}){0,3})$/;

function emptyState() {
    return {version: STATE_VERSION, nextCheckAt: 0, latest: null, notified: null};
}

export function parseVersion(text) {
    const match = typeof text === 'string' ? VERSION_RE.exec(text.trim()) : null;
    return match ? match[1].split('.').map(Number) : null;
}

export function isNewer(candidate, current) {
    const a = parseVersion(candidate);
    const b = parseVersion(current);
    if (!a || !b)
        return false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const diff = (a[i] ?? 0) - (b[i] ?? 0);
        if (diff !== 0)
            return diff > 0;
    }
    return false;
}

// The tag is network input: only a plain dotted version is ever kept or shown.
export function parseLatestTag(text) {
    const parts = parseVersion(parseJsonObject(text)?.tag_name);
    return parts ? parts.join('.') : null;
}

export function parseState(text) {
    const obj = parseJsonObject(text);
    if (obj?.version !== STATE_VERSION || !Number.isFinite(obj.nextCheckAt))
        return emptyState();
    return {
        version: STATE_VERSION,
        nextCheckAt: obj.nextCheckAt,
        latest: parseVersion(obj.latest) ? obj.latest : null,
        notified: parseVersion(obj.notified) ? obj.notified : null,
    };
}

export function serializeState(state) {
    return JSON.stringify(state);
}

// A deadline further away than one interval means the clock moved back.
export function isDue(state, now) {
    return now >= state.nextCheckAt || state.nextCheckAt > now + CHECK_INTERVAL_MS;
}

// A null `latest` is a failed check: retry sooner, keep what was known.
export function afterCheck(state, latest, now) {
    if (latest === null)
        return {...state, nextCheckAt: now + RETRY_INTERVAL_MS};
    return {...state, nextCheckAt: now + CHECK_INTERVAL_MS, latest};
}

export function availableUpdate(state, current) {
    return isNewer(state.latest, current) ? state.latest : null;
}

// The available update the user was not told about yet, or null: each version
// notifies once.
export function updateToNotify(state, current) {
    const latest = availableUpdate(state, current);
    return latest && (state.notified === null || isNewer(latest, state.notified)) ? latest : null;
}

export function markNotified(state, version) {
    return {...state, notified: version};
}

export function updateTitle(version, _ = s => s) {
    // Translators: %s is the version number of the newer release (e.g. "1.6.0").
    return vformat(_('Update available: %s'), version);
}

export function updateNotification(version, _ = s => s) {
    return {
        title: updateTitle(version, _),
        // Translators: the body of the "Update available" notification.
        body: _('Click to open the release page.'),
        urgency: Urgency.NORMAL,
    };
}
