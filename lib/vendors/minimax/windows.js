import {SESSION_MS, WEEKLY_MS} from '../parse-common.js';
import {ICON_SESSION, ICON_WEEKLY} from '../section-common.js';

const ICON_VIDEO = 'camera-video-symbolic';

// The general windows fill the shared keys; video is an add-on.
export const WINDOWS = Object.freeze([
    {key: 'session', icon: ICON_SESSION, label: _ => _('Session'), shared: 'session', fallbackMs: SESSION_MS},
    {key: 'weekly', icon: ICON_WEEKLY, label: _ => _('Weekly'), shared: 'weekly', fallbackMs: WEEKLY_MS},
    {key: 'videoSession', name: 'video', icon: ICON_VIDEO, label: _ => _('Video')},
    {key: 'videoWeekly', name: 'video_weekly', icon: ICON_VIDEO, label: _ => _('Video weekly')},
]);
