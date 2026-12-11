// What one vendor card in the popup shows, from its FetchResult. Pure: the
// card widget (ui/vendorSection.js) only applies it, and maps the colours to
// ones legible on the popup.
import {tooltipRows} from './format.js';
import {severityColor, Severity} from './severity.js';
import {incidentColor, incidentRow} from './incident.js';
import {attachTrends} from './trend.js';

// `res` is the result with its display settings applied, or undefined before
// any. Returns `{incident, incidentColor, plan?, message? | model?}`:
// `message` is `{text, dim?, color?, iconName?}`, `model` a section model.
export function cardModel(res, {
    adapter, now, fetchedAt = null, theme, sessions = null, activity = null, tooltipFormat = '',
    trend = null, incident = null, _ = s => s, ngettext = (s, p, n) => (n === 1 ? s : p),
}) {
    const card = {incident, incidentColor: incident ? incidentColor(incident.severity, theme) : null};
    if (!res)
        return {...card, message: {text: _('No data: use "Refresh all"'), dim: true}};
    if (res.kind === 'loading')
        return {...card, message: {text: _('Loading…'), dim: true}};
    if (!res.ok) {
        return {
            ...card,
            plan: adapter.errorPlan(res, _),
            message: {
                text: adapter.errorText(res, _),
                color: severityColor(Severity.CRITICAL, theme),
                iconName: 'dialog-warning-symbolic',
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
