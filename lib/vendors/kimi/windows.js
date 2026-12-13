import {ICON_SESSION, ICON_WEEKLY} from '../section-common.js';

// Most immediate first. The monthly pool has no `windowMs`: a row and tokens
// without pace.
export const WINDOWS = Object.freeze([
    // The 5h window is the immediate rate limit, so it maps to the shared
    // session_* keys (as zai maps its 5h window).
    {key: 'window', shared: 'session', icon: ICON_SESSION, label: _ => _('Window (5h)')},
    {key: 'weekly', shared: 'weekly', icon: ICON_WEEKLY, label: _ => _('Weekly')},
    {key: 'monthly', icon: ICON_WEEKLY, label: _ => _('Monthly'), suffixes: ['pct', 'reset']},
]);
