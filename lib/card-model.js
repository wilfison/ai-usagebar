// What one vendor card in the popup shows, from its FetchResult. Pure: the
// card widget (ui/vendorSection.js) only applies it, and maps the colours to
// ones legible on the popup.
import {format as formatCountdown, resetClock} from './countdown.js';
import {CREDENTIALS_UNREADABLE, FAILED, HTTP, NETWORK, NOT_LOGGED_IN} from './fetch-error.js';
import {ERROR_MARK, LOADING_MARK, STALE_MARK, tooltipRows, vformat} from './format.js';
import {severityColor, Severity} from './severity.js';
import {incidentColor, incidentRow} from './incident-view.js';
import {attachTrends} from './trend-line.js';

function textRow(text) {
    return {kind: 'text', text, tone: 'dim'};
}

// The rows to draw: the footer only dates a reading older than the last refresh.
export function drawnRows(rows, stale = false) {
    return stale || rows.some(r => r.kind === 'http-error') ? rows : rows.filter(r => r.kind !== 'footer');
}

// The same for the popup, which says at the top what the widget's footer does:
// the incident, how old the reading is, why it is, then the rest.
export function popupRows({model, incident, notice}) {
    const errors = model.rows.filter(r => r.kind === 'http-error');
    const rest = model.rows.filter(r => r.kind !== 'http-error' && r.kind !== 'footer');
    const at = incident ? 1 : 0;  // cardModel() puts its row first
    return [...rest.slice(0, at), ...notice ? [notice] : [], ...errors, ...rest.slice(at)];
}

// A reading is `aged` when the last refresh failed (`stale`) or when it is older
// than `maxAgeMs`, as one of a vendor nobody polls; `notice` is the row that says so.
function readingAge(res, {now, fetchedAt, maxAgeMs, theme, _}) {
    if (!res?.ok)
        return {readAt: null, aged: false, notice: null};
    const readAt = fetchedAt ?? new Date(now.getTime() - res.cacheAgeMs);
    const aged = res.stale === true || now.getTime() - readAt.getTime() > maxAgeMs;
    const notice = aged ? {
        kind: 'text',
        icon: 'document-open-recent-symbolic',
        // Translators: %s is a time (14:02), or a date and time (Jan 3, 14:02).
        text: vformat(_('Showing data from %s'), resetClock(readAt, now)),
        color: theme.orange,
    } : null;
    return {readAt, aged, notice};
}

// The usage beside the name of a collapsed card, `{text, color}`: the window
// nearest to its limit and its countdown. A vendor with no percentage, or none
// fetched yet, has no text.
export function headerSummary(res, {adapter, now, aged = false, theme, _ = s => s}) {
    if (!res)
        return {text: '', color: null};
    if (res.kind === 'loading')
        return {text: LOADING_MARK, color: null};
    if (!res.ok)
        return {text: ERROR_MARK, color: severityColor(Severity.CRITICAL, theme)};
    const {percent, resetsAt} = adapter.peakUsage(res.snapshot);
    const usage = typeof percent === 'number' ? `${percent}%` : '';
    const reset = usage && resetsAt ? ` · ${formatCountdown(resetsAt, now, _)}` : '';
    return {
        text: [`${usage}${reset}`, aged && STALE_MARK].filter(Boolean).join(' '),
        color: severityColor(adapter.severity(res.snapshot), theme),
    };
}

// An HTTP error's text is the response body, a network one's names the host
// and these hold a path, or may; any other code has a fixed wording.
const MAY_HOLD_PATH = Object.freeze([FAILED, NOT_LOGGED_IN, CREDENTIALS_UNREADABLE]);

function briefOf(res, _) {
    if (res.code === HTTP)
        return {brief: vformat(_('HTTP %s'), res.status)};
    if (res.code === NETWORK)
        return {brief: _('Could not reach the server')};
    return MAY_HOLD_PATH.includes(res.code ?? FAILED) ? {brief: _('Refresh failed: see the popup')} : {};
}

// `res` is the result with its display settings applied, or undefined before
// any. Returns `{incident, incidentColor, stale, aged, notice, summary, plan?, message? | model?}`:
// `message` is a text row of the section model, `model` a section model. `brief`
// stands in for an error text of free form, where that must not be on screen.
export function cardModel(res, {
    adapter, now, fetchedAt = null, maxAgeMs = Infinity, theme, sessions = null, activity = null, tooltipFormat = '',
    trend = null, incident = null, _ = s => s, ngettext = (s, p, n) => (n === 1 ? s : p),
}) {
    const {readAt, aged, notice} = readingAge(res, {now, fetchedAt, maxAgeMs, theme, _});
    const card = {
        stale: res?.stale === true, aged, notice,
        summary: headerSummary(res, {adapter, now, aged, theme, _}),
        incident, incidentColor: incident ? incidentColor(incident.severity, theme) : null,
    };
    if (!res)
        return {...card, message: textRow(_('No data: use "Refresh all"'))};
    if (res.kind === 'loading')
        return {...card, message: textRow(_('Loading…'))};
    if (!res.ok) {
        return {
            ...card,
            plan: adapter.errorPlan(res, _),
            message: {
                kind: 'text',
                text: adapter.errorText(res, _),
                color: severityColor(Severity.CRITICAL, theme),
                icon: 'dialog-warning-symbolic',
                ...res.loginCommand ? {copyText: res.loginCommand} : {},
                ...briefOf(res, _),
            },
        };
    }

    const ctx = {now, theme, _, ngettext};
    const model = adapter.buildSection(res.snapshot, {
        stale: res.stale,
        lastError: res.lastError,
        fetchedAt: readAt,
        sessions,
        activity,
    }, ctx);
    // A non-empty tooltip-format prepends additive text rows built from
    // this vendor's placeholders, above the structured layout.
    if (tooltipFormat) {
        const extra = tooltipRows(tooltipFormat, adapter.placeholders(res.snapshot, ctx));
        if (extra.length)
            model.rows = [...extra, ...model.rows];
    }
    if (trend)
        attachTrends(model.rows, adapter.notifyRows(res.snapshot, ctx), trend);
    if (incident)
        model.rows = [incidentRow(incident, theme, _), ...model.rows];
    return {...card, model};
}
