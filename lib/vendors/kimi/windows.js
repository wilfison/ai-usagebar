import {ICON_SESSION, ICON_WEEKLY} from '../section-common.js';

// Most immediate first. The monthly pool has no `windowMs`: a row without pace.
export const WINDOWS = Object.freeze([
    {key: 'window', icon: ICON_SESSION, label: _ => _('Window (5h)')},
    {key: 'weekly', icon: ICON_WEEKLY, label: _ => _('Weekly')},
    {key: 'monthly', icon: ICON_WEEKLY, label: _ => _('Monthly')},
]);
