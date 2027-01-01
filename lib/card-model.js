// What one vendor card in the popup shows, from its FetchResult. Pure: the
// card widget (ui/vendorSection.js) only applies it, and maps the colours to
// ones legible on the popup.
import {FAILED, HTTP, NETWORK} from './fetch-error.js';
import {tooltipRows, vformat} from './format.js';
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

// An HTTP error's text is the response body, a network one's names the host
// and a plain failure's may hold a path; any other code has a fixed wording.
function briefOf(res, _) {
    if (res.code === HTTP)
        return {brief: vformat(_('HTTP %s'), res.status)};
    if (res.code === NETWORK)
        return {brief: _('Could not reach the server')};
    return (res.code ?? FAILED) === FAILED ? {brief: _('Refresh failed: see the popup')} : {};
}

// `res` is the result with its display settings applied, or undefined before
// any. Returns `{incident, incidentColor, stale, plan?, message? | model?}`:
// `message` is a text row of the section model, `model` a section model. `brief`
// stands in for an error text of free form, where that must not be on screen.
export function cardModel(res, {
    adapter, now, fetchedAt = null, theme, sessions = null, activity = null, tooltipFormat = '',
    trend = null, incident = null, _ = s => s, ngettext = (s, p, n) => (n === 1 ? s : p),
}) {
    const card = {stale: res?.stale === true, incident, incidentColor: incident ? incidentColor(incident.severity, theme) : null};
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
                ...briefOf(res, _),
            },
        };
    }

    const ctx = {now, theme, _, ngettext};
    const model = adapter.buildSection(res.snapshot, {
        stale: res.stale,
        lastError: res.lastError,
        fetchedAt: fetchedAt ?? new Date(now.getTime() - res.cacheAgeMs),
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
