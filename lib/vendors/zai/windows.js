import {SESSION_MS, WEEKLY_MS, MONTH_MS} from '../parse-common.js';
import {ICON_SESSION, ICON_WEEKLY} from '../section-common.js';

export const WINDOWS = Object.freeze([
    {key: 'session', icon: ICON_SESSION, label: _ => _('Session (5h)'), shared: 'session', fallbackMs: SESSION_MS},
    {key: 'weekly', icon: ICON_WEEKLY, label: _ => _('Weekly'), shared: 'weekly', fallbackMs: WEEKLY_MS},
    {key: 'mcp', icon: 'starred-symbolic', label: _ => _('MCP tools (monthly)'), fallbackMs: MONTH_MS},
]);
