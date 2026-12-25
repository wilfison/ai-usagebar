// What one vendor card in the popup shows, from its FetchResult. Pure: the
// card widget (ui/vendorSection.js) only applies it, and maps the colours to
// ones legible on the popup.
import {HTTP} from './fetch-error.js';
import {tooltipRows, vformat} from './format.js';
import {severityColor, Severity} from './severity.js';
import {incidentColor, incidentRow} from './incident-view.js';
import {attachTrends} from './trend-line.js';

function textRow(text) {
    return {kind: 'text', text, tone: 'dim'};
}

// `res` is the result with its display settings applied, or undefined before
// any. Returns `{incident, incidentColor, plan?, message? | model?}`:
// `message` is a text row of the section model, `model` a section model. The
// message of an HTTP error is the response body; its `brief` is the status alone.
export function cardModel(res, {
    adapter, now, fetchedAt = null, theme, sessions = null, activity = null, tooltipFormat = '',
    trend = null, incident = null, _ = s => s, ngettext = (s, p, n) => (n === 1 ? s : p),
}) {
    const card = {incident, incidentColor: incident ? incidentColor(incident.severity, theme) : null};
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
                ...res.code === HTTP ? {brief: vformat(_('HTTP %s'), res.status)} : {},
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
