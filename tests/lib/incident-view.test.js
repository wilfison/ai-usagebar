import system from 'system';

import {IncidentSeverity} from '../../lib/incident.js';
import {defaultTheme} from '../../lib/theme.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {incidentRow, incidentColor} from '../../lib/incident-view.js';

describe('incidentRow', () => {
    const theme = defaultTheme();

    it('a warning text row in the severity colour, labelled by status', () => {
        const row = incidentRow({severity: 'partial_outage', title: 'Claude Code down', url: 'u'}, theme, s => `T:${s}`);
        assertDeepEqual(row, {kind: 'text', icon: 'dialog-warning-symbolic', text: 'Claude Code down', color: theme.orange, subtitle: 'T:Partial outage', url: 'u'});
    });

    it('maps each severity to the status page colour', () => {
        assertEqual(incidentColor(IncidentSeverity.MAJOR, theme), theme.red);
        assertEqual(incidentColor(IncidentSeverity.PARTIAL, theme), theme.orange);
        assertEqual(incidentColor(IncidentSeverity.DEGRADED, theme), theme.yellow);
        assertEqual(incidentColor(IncidentSeverity.MAINTENANCE, theme), theme.blue);
    });
});

system.exit(summary());
