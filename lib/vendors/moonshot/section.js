import {severityColor} from '../../severity.js';
import {vformat, formatMoney} from '../../format.js';
import {closingRows, tankRow} from '../section-common.js';
import {moonshotSeverity} from './parser.js';

const ICON_BALANCE = 'utilities-system-monitor-symbolic';
const ICON_BLOCKED = 'dialog-warning-symbolic';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const rows = [];
    const cur = snapshot.currency;
    const money = x => formatMoney(x, cur);
    const color = severityColor(moonshotSeverity(snapshot), theme);

    rows.push({
        kind: 'gauge',
        icon: ICON_BALANCE,
        title: _('Balance'),
        pct: null,
        value: money(snapshot.available),
        // Translators: %s are money amounts (cash, voucher credit).
        subLine: vformat(_('cash %s · voucher %s'), money(snapshot.cash), money(snapshot.voucher)),
        color,
    });
    if (snapshot.tank)
        rows.push(tankRow(snapshot.available, snapshot.tank, money, color, _));
    if (snapshot.available <= 0)
        rows.push({kind: 'text', icon: ICON_BLOCKED, text: _('Out of credit: inference blocked'), tone: 'dim'});

    rows.push(...closingRows(meta, theme, _));
    // Moonshot is a brand name, kept verbatim.
    return {title: 'Moonshot', plan: 'Moonshot', rows};
}
