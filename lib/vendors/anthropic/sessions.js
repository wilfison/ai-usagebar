import {severityFor} from '../../severity.js';
import {vformat, localTimeHms} from '../../format.js';
import {spacerRow, groupHeading, groupedUsage} from '../section-common.js';
import {SHOWN_SESSIONS} from '../../context/parser.js';
import {isIdle} from '../../context/activity.js';

const tokenFormat = new Intl.NumberFormat();

function formatTokens(n) {
    return tokenFormat.format(n);
}

// One grouped row per recent Claude Code session: how much of the context
// window its latest response used, coloured like a quota.
function sessionRow(session, theme, _) {
    const name = session.title ?? vformat(_('session %s'), session.sessionId.slice(0, 8));
    const label = `${session.project ?? _('unknown project')} · ${name}`;
    const model = session.model ?? _('unknown model');
    const lastActive = localTimeHms(session.lastActive);
    const u = session.usage;
    let percent = 0, valueText, detail;
    if (u.state === 'tokens' && u.percent !== null) {
        percent = Math.min(100, u.percent);
        valueText = `${percent}%`;
        // Translators: "84,000 / 200,000 tokens · claude-opus-5 · last active 14:03:12".
        detail = vformat(_('%s / %s tokens · %s · last active %s'),
            formatTokens(u.inputTokens), formatTokens(u.windowTokens), model, lastActive);
    } else if (u.state === 'tokens') {
        valueText = vformat(_('%s tokens'), formatTokens(u.inputTokens));
        detail = vformat(_('window size is not configured · %s · last active %s'), model, lastActive);
    } else if (u.state === 'compacted') {
        valueText = _('compacted');
        detail = vformat(_('compacted · waiting for the next response · %s · last active %s'), model, lastActive);
    } else {
        valueText = _('unknown');
        detail = vformat(_('context usage unavailable · %s · last active %s'), model, lastActive);
    }
    // Keyed by session id: two sessions can share a title.
    return groupedUsage({
        group: `session:${session.sessionId}`,
        label,
        percent,
        valueText,
        detail,
        severity: severityFor(percent),
    }, theme);
}

// "2 working · 1 waiting": only the counts that are not zero.
export function activityText(activity, ngettext) {
    const parts = [];
    if (activity.working > 0) {
        // Translators: %d Claude Code sessions are busy working right now.
        parts.push(vformat(ngettext('%d working', '%d working', activity.working), activity.working));
    }
    if (activity.waiting > 0) {
        // Translators: %d Claude Code sessions wait for the user (a question or a permission prompt).
        parts.push(vformat(ngettext('%d waiting for you', '%d waiting for you', activity.waiting), activity.waiting));
    }
    return parts.join(' · ');
}

// The Sessions group of the card: the running CLIs, then the recent transcripts.
export function sessionRows(scan, activity, theme, _, ngettext) {
    const active = !isIdle(activity);
    if (!scan && !active)
        return [];
    const rows = [spacerRow(), groupHeading(_('Sessions'))];
    if (active)
        rows.push({kind: 'text', text: activityText(activity, ngettext), tone: 'fg'});
    if (!scan)
        return rows;
    if (scan.error) {
        rows.push({kind: 'text', text: scan.error, tone: 'dim'});
        return rows;
    }
    if (scan.sessions.length === 0) {
        // Not under "1 working": the two are read from different directories.
        if (!active)
            rows.push({kind: 'text', text: _('no recent Claude Code sessions'), tone: 'dim'});
        return rows;
    }
    for (const session of scan.sessions.slice(0, SHOWN_SESSIONS))
        rows.push(sessionRow(session, theme, _));
    const more = scan.discovered - Math.min(scan.sessions.length, SHOWN_SESSIONS);
    if (more > 0)
        rows.push({kind: 'text', text: vformat(ngettext('… and %d more session', '… and %d more sessions', more), more), tone: 'dim'});
    return rows;
}
