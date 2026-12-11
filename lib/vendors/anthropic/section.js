import {severityFor, severityColor} from '../../severity.js';
import {vformat, localTimeHms} from '../../format.js';
import {
    closingRows, resetCreditRows, spacerRow, groupHeading, groupedUsage, expiryText, pacedWindowRow, ICON_SESSION, ICON_WEEKLY,
} from '../section-common.js';
import {SHOWN_SESSIONS} from '../../context/parser.js';
import {isIdle} from '../../context/activity.js';
import {SESSION_MS, WEEKLY_MS, ExtraStatus} from './parser.js';
import {formatExtraAmount, extraPercent, formatMinor} from './present.js';

const ICON_SONNET = 'starred-symbolic';
const ICON_EXTRA = 'utilities-system-monitor-symbolic';
const ICON_CLOUD = 'weather-overcast-symbolic';
const ICON_CREDITS = 'starred-symbolic';

function windowRow(icon, title, win, windowMs, ctx) {
    return pacedWindowRow({...ctx, icon, title, pct: win.utilizationPct, resetsAt: win.resetsAt, windowMs});
}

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

function sessionRows(scan, activity, theme, _, ngettext) {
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

// Why provider-disabled extra usage stopped; an active one needs no note.
function extraStatusNote(status, _) {
    switch (status) {
    case ExtraStatus.OUT_OF_CREDITS:
        return _('out of credits');
    case ExtraStatus.MONTHLY_LIMIT_REACHED:
        return _('monthly limit reached');
    case ExtraStatus.UNAVAILABLE:
        return _('currently unavailable');
    default:
        return null;
    }
}

function extraRow(extra, theme, _) {
    const note = extraStatusNote(extra.status, _);
    const withNote = line => (note ? `${line} · ${note}` : line);
    // No cap means no denominator: the spend is shown without a bar (no `pct`).
    if (extra.limitCents === null) {
        return {
            kind: 'gauge',
            icon: ICON_EXTRA,
            title: _('Extra usage'),
            value: formatExtraAmount(extra, extra.spentCents, _),
            subLine: withNote(_('Limit: none reported')),
            color: null,
        };
    }
    const extraPct = extraPercent(extra);
    return {
        kind: 'gauge',
        icon: ICON_EXTRA,
        title: _('Extra usage'),
        pct: extraPct,
        value: formatExtraAmount(extra, extra.spentCents, _),
        subLine: withNote(vformat(_('Limit: %s'), formatExtraAmount(extra, extra.limitCents, _))),
        color: severityColor(severityFor(extraPct), theme),
    };
}

// The remaining credit is the headline (a prepaid balance, not a quota); the
// bar meters the share spent. A remaining above the limit is shown as sent.
function cloudCreditsRow(c, {now, theme, _}) {
    const remaining = Math.min(c.remainingCents, c.limitCents);
    const spent = c.limitCents - remaining;
    const pct = Math.round((spent * 100) / c.limitCents);
    // Translators: "$0.00 of $250.00 used (0%)": cloud session credits spent of the grant.
    let subLine = vformat(_('%s of %s used (%d%%)'), formatMinor(spent, 2, 'USD'), formatMinor(c.limitCents, 2, 'USD'), pct);
    subLine += ` · ${expiryText(c.expiresAt, now, _)}`;
    if (c.locked)
        subLine += ` · ${_('locked')}`;
    return {
        kind: 'gauge',
        icon: ICON_CLOUD,
        title: _('Cloud session credits'),
        pct,
        value: formatMinor(c.remainingCents, 2, 'USD'),
        subLine,
        color: severityColor(severityFor(pct), theme),
    };
}

function usageCreditsRows(u, _) {
    const rows = [
        {kind: 'text', icon: ICON_CREDITS, text: _('Usage credits'), tone: 'fg'},
        {kind: 'text', text: vformat(_('balance: %s'), formatMinor(u.amountMinor, u.decimalPlaces, u.currency)), tone: 'dim'},
    ];
    // Not reported stays absent, never an invented "off".
    if (u.autoReload !== null)
        rows.push({kind: 'text', text: u.autoReload ? _('auto-reload: on') : _('auto-reload: off'), tone: 'dim'});
    return rows;
}

export function buildSection(snapshot, meta, ctx) {
    const {now, theme, _, ngettext} = ctx;
    const rows = [];

    if (snapshot.session)
        rows.push(windowRow(ICON_SESSION, _('Session'), snapshot.session, SESSION_MS, ctx));
    rows.push(windowRow(ICON_WEEKLY, _('Weekly'), snapshot.weekly, WEEKLY_MS, ctx));
    if (snapshot.sonnet)
        rows.push(windowRow(ICON_SONNET, _('Sonnet only'), snapshot.sonnet, null, ctx));

    // Model-scoped weekly caps (e.g. Fable). Same weekly window kind as above;
    // the title is the API's model display name, a brand label kept verbatim
    // (outside `_()`).
    for (const sw of snapshot.scoped ?? [])
        rows.push(windowRow(ICON_WEEKLY, sw.label, sw, WEEKLY_MS, ctx));

    const extra = snapshot.extra;
    if (extra)
        rows.push(extraRow(extra, theme, _));
    if (snapshot.cloudCredits)
        rows.push(cloudCreditsRow(snapshot.cloudCredits, ctx));
    if (snapshot.usageCredits)
        rows.push(...usageCreditsRows(snapshot.usageCredits, _));

    const grants = (snapshot.resets ?? []).map(r => ({title: r.label, expiresAt: r.endsAt}));
    rows.push(...resetCreditRows(grants, now, _));

    rows.push(...sessionRows(meta.sessions, meta.activity, theme, _, ngettext));

    rows.push(...closingRows(meta, ctx));

    return {title: planTitle(snapshot.plan, _), plan: snapshot.plan, rows};
}

// The card title, also for an error: the plan comes from the credentials.
export function planTitle(plan, _ = (s) => s) {
    // Translators: %s is the Anthropic plan name (e.g. "Max"), kept verbatim.
    return vformat(_('Claude %s'), plan);
}
