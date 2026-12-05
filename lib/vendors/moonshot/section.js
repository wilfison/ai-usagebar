import {vformat, formatMoney} from '../../format.js';
import {balanceSection} from '../balance-common.js';
import {severity} from './parser.js';

const ICON_BLOCKED = 'dialog-warning-symbolic';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const money = x => formatMoney(x, snapshot.currency);
    return balanceSection({
        // Moonshot is a brand name, kept verbatim.
        title: 'Moonshot',
        snapshot,
        severity: severity(snapshot),
        // Translators: %s are money amounts (cash, voucher credit).
        subLine: vformat(_('cash %s · voucher %s'), money(snapshot.cash), money(snapshot.voucher)),
        status: snapshot.balance <= 0 ? {icon: ICON_BLOCKED, text: _('Out of credit: inference blocked')} : null,
    }, meta, theme, _);
}
