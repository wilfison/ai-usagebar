import {ICON_SESSION, ICON_WEEKLY} from '../section-common.js';

export const SESSION = {key: 'session', shared: 'session', icon: ICON_SESSION, label: _ => _('Codex 5h')};
export const WEEKLY = {key: 'weekly', shared: 'weekly', icon: ICON_WEEKLY, label: _ => _('Codex weekly')};
export const CODE_REVIEW = {key: 'codeReview', notifyKey: 'code-review', icon: 'system-run-symbolic', label: _ => _('Code review (weekly)')};

export const WINDOWS = Object.freeze([SESSION, WEEKLY, CODE_REVIEW]);
