import {ICON_SESSION, ICON_WEEKLY} from '../section-common.js';

// The API budget is the primary window, Vibe Code the second one.
export const WINDOWS = Object.freeze([
    {key: 'api', icon: ICON_SESSION, label: _ => _('API budget')},
    {key: 'vibe', icon: ICON_WEEKLY, label: _ => _('Vibe Code budget')},
]);
