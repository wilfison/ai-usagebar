import {ICON_SESSION, ICON_WEEKLY} from '../section-common.js';

export const WINDOWS = Object.freeze([
    {key: 'session', icon: ICON_SESSION, label: _ => _('Session'), shared: 'session'},
    {key: 'weekly', icon: ICON_WEEKLY, label: _ => _('Weekly'), shared: 'weekly'},
    {key: 'monthly', icon: ICON_WEEKLY, label: _ => _('Monthly')},
]);
