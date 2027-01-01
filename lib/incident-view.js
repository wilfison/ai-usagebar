// How an incident (lib/incident.js) is shown: its colour and popup row.
import {IncidentSeverity, incidentStatusLabel} from './incident.js';

export function incidentColor(severity, theme) {
    switch (severity) {
    case IncidentSeverity.MAJOR: return theme.red;
    case IncidentSeverity.PARTIAL: return theme.orange;
    case IncidentSeverity.DEGRADED: return theme.yellow;
    default: return theme.blue;
    }
}

// The row above a card's metrics; the popup opens its `url`, the status page.
export function incidentRow(incident, theme, _ = s => s) {
    return {
        kind: 'text',
        icon: 'dialog-warning-symbolic',
        text: incident.title,
        color: incidentColor(incident.severity, theme),
        subtitle: incidentStatusLabel(incident.severity, _),
        url: incident.url,
    };
}
