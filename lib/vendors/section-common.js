import {localTimeHm, localDateHm, vformat, pluralEn} from '../format.js';
import {format as formatCountdown, formatWithClock} from '../countdown.js';
import {severityColor} from '../severity.js';
import {calc} from '../pacing.js';
import {defaultTheme} from '../theme.js';
import {capitalize} from './parse-common.js';
import {httpErrorRow} from './error-text.js';
import {paceFields} from './pace-text.js';

export const ICON_FOOTER = 'emblem-synchronizing-symbolic';
export const ICON_SESSION = 'alarm-symbolic';
export const ICON_WEEKLY = 'x-office-calendar-symbolic';

export function footerRow(meta, _ = (s) => s) {
    const updated = meta.fetchedAt ? localTimeHm(meta.fetchedAt) : '-';
    return {
        kind: 'footer',
        icon: ICON_FOOTER,
        updated,
        text: vformat(_('Updated %s'), updated),
    };
}

// What every vendor's buildSection, placeholders and notifyRows read: the
// instant, the theme, the translator and its plural form. Missing fields take
// their defaults (the default palette, English), so a caller names only what it has.
export function renderCtx({now = new Date(), theme = defaultTheme(), _ = (s) => s, ngettext = pluralEn} = {}) {
    return {now, theme, _, ngettext};
}

// The last rows of every section: the HTTP error, if any, then the footer.
// `errorTexts` are the vendor's own error codes, as for errorText; the
// adapter puts them in the section's context.
export function closingRows(meta, {theme, _, errorTexts = {}}) {
    const err = httpErrorRow(meta, theme, _, errorTexts);
    return err ? [err, footerRow(meta, _)] : [footerRow(meta, _)];
}

export function noWindowsRow(_ = (s) => s) {
    return {kind: 'text', text: _('no usage windows reported'), tone: 'dim'};
}

export function spacerRow() {
    return {kind: 'spacer'};
}

export function groupHeading(label) {
    return {kind: 'group-heading', label};
}

// A null severity paints the fill muted (a breakdown share, not a quota).
export function groupedUsage({group = '', label, percent, valueText, detail = null, severity = null}, theme) {
    return {
        kind: 'grouped',
        key: `${group}\u0000${label}`,
        label,
        pct: percent,
        valueText,
        detail,
        severity,
        color: severity ? severityColor(severity, theme) : theme.dim,
        trackColor: theme.barEmpty,
    };
}

export function expiryText(expiresAt, now, _ = (s) => s) {
    if (expiresAt === null || expiresAt === undefined)
        return _('no expiry reported');
    if (expiresAt.getTime() <= now.getTime())
        return vformat(_('expired %s'), localDateHm(expiresAt));
    // Translators: "expires Oct 22 16:00 (3d 4h)": the date and time, then a countdown.
    return vformat(_('expires %s (%s)'), localDateHm(expiresAt), formatCountdown(expiresAt, now, _));
}

// A credit without an expiry sorts first, as upstream does.
function byExpiry(a, b) {
    return (a.expiresAt?.getTime() ?? -Infinity) - (b.expiresAt?.getTime() ?? -Infinity);
}

// Banked resets as a Resets heading plus one row per credit, soonest first:
// the title (or `fallbackTitle`) over the expiry, or the expiry alone.
export function resetCreditRows(credits, now, _ = (s) => s, fallbackTitle = null) {
    if (!credits || credits.length === 0)
        return [];
    const rows = [groupHeading(_('Resets'))];
    for (const c of [...credits].sort(byExpiry)) {
        const expiry = capitalize(expiryText(c.expiresAt, now, _));
        const title = c.title ?? fallbackTitle;
        rows.push(title ? {kind: 'text', text: title, subtitle: expiry} : {kind: 'text', text: expiry});
    }
    return rows;
}

// Translators: "40% used": how much of a usage window is spent.
export const usedText = (pct, _ = s => s) => vformat(_('%d%% used'), pct);

// A usage-window row: the bar, its countdown and, with a `pace`, the marker.
export function windowRow({icon, title, pct, resetsAt, pace, now, theme, _ = (s) => s, footnote = true, subtitle}) {
    return {
        kind: 'window',
        icon,
        title,
        pct,
        usedText: usedText(pct, _),
        reset: formatCountdown(resetsAt, now, _),
        subtitle: subtitle ?? formatWithClock(resetsAt, now, _),
        ...paceFields(pct, pace, theme, _, {footnote}),
    };
}

// A window row paced against its length; a null `windowMs` (no fixed window,
// like a pool that resets from an order date) is a plain severity bar. `win`
// gives the three figures at once.
export function pacedWindowRow({win = {}, pct = win.utilizationPct, resetsAt = win.resetsAt, windowMs = win.windowMs, now, ...rest}) {
    const pace = windowMs === null || windowMs === undefined
        ? null
        : calc({usagePct: pct, reset: resetsAt, now, windowMs});
    return windowRow({pct, resetsAt, pace, now, ...rest});
}

// The consumption bar of a balance tank (lib/balance.js); `money` formats an
// amount in the vendor's currency.
export function tankRow(balance, tank, money, color, _ = (s) => s) {
    return {
        kind: 'gauge',
        icon: 'battery-good-symbolic',
        title: _('Balance tank'),
        pct: tank.pct,
        value: `${tank.pct}%`,
        // Translators: "75% of $200.00 used ($50.00 left)": consumed share of the balance tank.
        subLine: vformat(_('%s%% of %s used (%s left)'), tank.pct, money(tank.limit), money(Math.max(0, balance))),
        color,
    };
}
