import {ICON_SESSION, ICON_WEEKLY} from '../section-common.js';

export const SESSION = {key: 'session', shared: 'session', icon: ICON_SESSION, label: _ => _('Codex 5h')};
export const WEEKLY = {key: 'weekly', shared: 'weekly', icon: ICON_WEEKLY, label: _ => _('Codex weekly')};
export const CODE_REVIEW = {key: 'codeReview', notifyKey: 'code-review', icon: 'system-run-symbolic', label: _ => _('Code review (weekly)')};

// A Business account's own spending cap: no window length, so never paced
// (fallbackMs 0).
export const SPEND = {
    key: 'spendLimit', name: 'spend', notifyKey: 'spend', icon: 'security-high-symbolic', fallbackMs: 0, suffixes: ['pct', 'reset'],
    // Translators: a Codex Business user's own spending cap, set by the workspace.
    label: _ => _('Individual limit'),
};

export const WINDOWS = Object.freeze([SESSION, WEEKLY, SPEND, CODE_REVIEW]);
