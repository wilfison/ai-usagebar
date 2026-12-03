import {severityColor} from '../../severity.js';
import {vformat, formatMoney} from '../../format.js';
import {closingRows, tankRow} from '../section-common.js';
import {deepseekSeverity} from './parser.js';

const ICON_BALANCE = 'utilities-system-monitor-symbolic';
const ICON_AVAIL = 'emblem-ok-symbolic';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const rows = [];
    const cur = snapshot.currency;

    rows.push({
        kind: 'gauge',
        icon: ICON_BALANCE,
        title: _('Balance'),
        pct: null, // no bar: DeepSeek is a raw balance, not a utilization %
        value: formatMoney(snapshot.balance, cur),
        // Translators: %s are money amounts (granted credit, topped-up credit).
        subLine: vformat(_('granted %s · topped-up %s'),
            formatMoney(snapshot.granted, cur), formatMoney(snapshot.toppedUp, cur)),
        color: severityColor(deepseekSeverity(snapshot), theme),
    });
    if (snapshot.tank)
        rows.push(tankRow(snapshot.balance, snapshot.tank, x => formatMoney(x, cur), severityColor(deepseekSeverity(snapshot), theme), _));

    rows.push({
        kind: 'text',
        icon: ICON_AVAIL,
        text: snapshot.isAvailable ? _('API available') : _('API unavailable'),
        tone: 'dim',
    });

    rows.push(...closingRows(meta, theme, _));

    // DeepSeek is a brand name, kept verbatim, not wrapped for translation.
    return {title: 'DeepSeek', plan: 'DeepSeek', rows};
}
