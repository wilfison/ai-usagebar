import {localTimeHm, vformat, sanitizeUntrusted, pluralEn, PARTIAL_ECHO_NOTE} from '../format.js';
import {formatBackoff, format as formatCountdown, formatWithClock, localDateHm} from '../countdown.js';
import {severityColor, severityFor} from '../severity.js';
import {calc, paceGlyph, PaceState, PaceVerdict} from '../pacing.js';
import {fillColors} from '../pace-fill.js';
import {defaultTheme} from '../theme.js';
import {HTTP, RATE_LIMITED, AUTH_REJECTED, INVALID_MAPPING, NO_ACCESS_TOKEN, TOKEN_REFRESH_FAILED, KEYRING_LOCKED, isAuthStatus} from '../fetch-error.js';
import {capitalize} from './parse-common.js';

const ERROR_WRAP_COLS = 35;

export const ICON_ERR_SERVER = 'dialog-error-symbolic';
export const ICON_ERR_CLIENT = 'dialog-warning-symbolic';
export const ICON_FOOTER = 'emblem-synchronizing-symbolic';
export const ICON_SESSION = 'alarm-symbolic';
export const ICON_WEEKLY = 'x-office-calendar-symbolic';

export function wrapWords(text, width) {
    const words = String(text ?? '').split(/\s+/u).filter(w => w.length > 0);
    if (words.length === 0)
        return [];

    const lines = [];
    let line = '';
    for (const w of words) {
        if (line === '')
            line = w;
        else if (line.length + 1 + w.length <= width)
            line += ` ${w}`;
        else {
            lines.push(line);
            line = w;
        }
    }
    lines.push(line);
    return lines;
}

export function rateLimitedText(retryInMs, _ = (s) => s) {
    return vformat(_('rate limited; next attempt in %s'), formatBackoff(retryInMs, _));
}

export function authRejectedText(status, _ = (s) => s) {
    return vformat(_('HTTP %d: authentication rejected; credentials may be missing, expired, or invalid'), status);
}

// The redaction note stands in for a whole message or body, in English
// (it is also logged); the popup shows it translated.
function untrusted(text, _) {
    return text === PARTIAL_ECHO_NOTE ? _("The provider's answer quoted the key, so it is not shown.") : text;
}

// A rejected credential, with the command that signs in again when known.
function authText(e, _) {
    return e.loginCommand
        // Translators: %s is a command to run in a terminal, e.g. `claude`.
        ? `${authRejectedText(e.status, _)}. ${vformat(_('Run %s to sign in again.'), `\`${e.loginCommand}\``)}`
        : authRejectedText(e.status, _);
}

// The text for an error FetchResult, by its code; a coded error is
// translated here because main.js has no translator. `texts` are a vendor's
// own codes (its adapter's `errorTexts`, `(e, _) => string`), used for both
// the error and the stale row. Any other code shows the result's own message.
const ERROR_TEXT = {
    [RATE_LIMITED]: (e, _) => rateLimitedText(e.retryInMs, _),
    [AUTH_REJECTED]: authText,
    [INVALID_MAPPING]: (_e, _) => _('The custom provider mapping or extra headers are not valid; fix them in the preferences.'),
    // Translators: %s is a command to run in a terminal, e.g. `claude`.
    [NO_ACCESS_TOKEN]: (e, _) => vformat(_('No access token: run %s to log in.'), `\`${e.loginCommand}\``),
    // Translators: %s is a command to run in a terminal, e.g. `codex login`.
    [TOKEN_REFRESH_FAILED]: (e, _) => vformat(_('Token refresh failed: run %s to sign in again.'), `\`${e.loginCommand}\``),
    [KEYRING_LOCKED]: (_e, _) => _('Keyring is locked. Unlock it to read the API key.'),
};

export function errorText(res, _ = (s) => s, texts = {}) {
    const own = (ownText(texts, res.code) ?? ERROR_TEXT[res.code])?.(res, _);
    if (own !== undefined)
        return own;
    // A vendor code its adapter does not word (and so carries no message)
    // still says what failed.
    if (typeof res.message !== 'string')
        return Number.isInteger(res.status) ? vformat(_('HTTP %s'), res.status) : String(res.code);
    return untrusted(res.message, _);
}

// The status line of the failure behind a stale result, by its code; a code
// without one (a parse failure) draws no row.
const ERROR_STATUS = {
    [RATE_LIMITED]: (e, _) => rateLimitedText(e.retryInMs, _),
    [AUTH_REJECTED]: authText,
    // A 401/403 recorded as plain HTTP (it never is) still reads as one.
    [HTTP]: (e, _) => (isAuthStatus(e.status) ? authRejectedText(e.status, _) : vformat(_('HTTP %s'), e.status)),
};

function ownText(texts, code) {
    return Object.hasOwn(texts, code) ? texts[code] : undefined;
}

export function httpErrorRow(meta, theme, _ = (s) => s, texts = {}) {
    const e = meta.lastError;
    const status = e ? (ownText(texts, e.code) ?? ERROR_STATUS[e.code])?.(e, _) : undefined;
    if (status === undefined)
        return null;
    const server = e.status >= 500;
    // Only a plain HTTP error shows its body; a 401/403 one never does.
    const body = e.code === HTTP && !isAuthStatus(e.status) ? e.message : '';
    return {
        kind: 'http-error',
        icon: server ? ICON_ERR_SERVER : ICON_ERR_CLIENT,
        color: server ? theme.red : theme.orange,
        code: e.code,
        status,
        lines: wrapWords(untrusted(sanitizeUntrusted(body), _), ERROR_WRAP_COLS),
    };
}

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

// The warning beside a paced window's title, empty while the pace is calm.
// The raw English labels of pacing.js never reach the UI.
export function paceAlert(pacing, _ = (s) => s) {
    if (pacing.state === PaceState.LIMIT)
        return _('Limit reached');
    if (pacing.state !== PaceState.OK)
        return '';
    if (pacing.verdict === PaceVerdict.CRITICAL && pacing.runsOutAt)
        // Translators: "Limit in 1h 04m": when the window runs out at the current pace.
        return vformat(_('Limit in %s'), formatCountdown(pacing.runsOutAt, pacing.now, _));
    if (pacing.verdict === PaceVerdict.OVER || pacing.verdict === PaceVerdict.CRITICAL)
        // Translators: "~20% over pace": projected usage at the reset beyond 100%.
        return vformat(_('~%d%% over pace'), Math.round(pacing.projectedPct - 100));
    return '';
}

// The line under a paced window: how far through it we are, and by how much
// usage leads or trails that.
export function paceFootnote(pacing, _ = (s) => s) {
    if (pacing.state === PaceState.ESTIMATING)
        return _('Estimating…');
    if (pacing.state !== PaceState.OK)
        return '';
    let label = _('on track');
    if (pacing.delta > 0)
        label = vformat(_('%dpts ahead'), pacing.delta);
    else if (pacing.delta < 0)
        label = vformat(_('%dpts under'), -pacing.delta);
    const projected = projectedPct(pacing);
    if (projected !== null)
        // Translators: "42% elapsed · 3pts ahead · on pace for 79%": how much of the window
        // has passed, the pace, then the usage at the reset if that pace holds.
        return vformat(_('%d%% elapsed · %s · on pace for %d%%'), pacing.elapsedPct, label, projected);
    // Translators: "42% elapsed · 3pts ahead": how much of the window has passed, then the pace.
    return vformat(_('%d%% elapsed · %s'), pacing.elapsedPct, label);
}

// Withheld for the first tenth of the window, as upstream does: an early
// reading projects four-digit figures. A zero projection means no usage yet.
export const PROJECTION_MIN_ELAPSED = 10;
export const PROJECTION_MAX = 999;

// Rounded like paceAlert(), so "~20% over pace" sits with "on pace for 120%".
function projectedPct(pacing) {
    const projected = pacing.projectedPct;
    if (typeof projected !== 'number' || !Number.isFinite(projected) || projected <= 0)
        return null;
    if (pacing.elapsedPct < PROJECTION_MIN_ELAPSED)
        return null;
    return Math.min(PROJECTION_MAX, Math.round(projected));
}

// The colour and pace fields of a window row. `pace` null means the window
// is not paced at all; a marker is drawn only while pace is meaningful.
export function paceFields(pct, pace, theme, _ = (s) => s, {footnote = true} = {}) {
    if (!pace)
        return {color: severityColor(severityFor(pct), theme), paceGlyph: ''};
    const marked = pace.state === PaceState.OK || pace.state === PaceState.ESTIMATING;
    const {base, over} = fillColors(pct, pace.verdict ?? null, theme);
    const fields = {color: base, paceGlyph: paceGlyph(pace.ratioPace, pace.state)};
    if (marked) {
        fields.elapsedPct = pace.elapsedPct;
        if (over)
            fields.paceColor = over;
    }
    if (footnote) {
        fields.paceAlert = paceAlert(pace, _);
        fields.paceFootnote = paceFootnote(pace, _);
    }
    return fields;
}

// A usage-window row: the bar, its countdown and, with a `pace`, the marker.
export function windowRow({icon, title, pct, resetsAt, pace, now, theme, _ = (s) => s, footnote = true, subtitle}) {
    return {
        kind: 'window',
        icon,
        title,
        pct,
        // Translators: "40% used": how much of a usage window is spent.
        usedText: vformat(_('%d%% used'), pct),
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
