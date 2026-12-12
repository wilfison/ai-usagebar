import {severityFor, severityColor} from '../../severity.js';
import {vformat} from '../../format.js';
import {closingRows, resetCreditRows, expiryText, pacedWindowRow, ICON_SESSION, ICON_WEEKLY} from '../section-common.js';
import {SESSION_MS, WEEKLY_MS} from '../parse-common.js';
import {ExtraStatus} from './credits.js';
import {resetCredits} from './readings.js';
import {formatExtraAmount, extraPercent, formatMinor} from './present.js';
import {sessionRows} from './sessions.js';

const ICON_SONNET = 'starred-symbolic';
const ICON_EXTRA = 'utilities-system-monitor-symbolic';
const ICON_CLOUD = 'weather-overcast-symbolic';
const ICON_CREDITS = 'starred-symbolic';

function windowRow(icon, title, win, windowMs, ctx) {
    return pacedWindowRow({...ctx, icon, title, pct: win.utilizationPct, resetsAt: win.resetsAt, windowMs});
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

    rows.push(...resetCreditRows(resetCredits(snapshot), now, _));

    rows.push(...sessionRows(meta.sessions, meta.activity, theme, _, ngettext));

    rows.push(...closingRows(meta, ctx));

    return {title: planTitle(snapshot.plan, _), plan: snapshot.plan, rows};
}

// The card title, also for an error: the plan comes from the credentials.
export function planTitle(plan, _ = (s) => s) {
    // Translators: %s is the Anthropic plan name (e.g. "Max"), kept verbatim.
    return vformat(_('Claude %s'), plan);
}
