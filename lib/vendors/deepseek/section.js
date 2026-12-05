import {vformat, formatMoney} from '../../format.js';
import {balanceSection} from '../balance-common.js';
import {severity} from './parser.js';

const ICON_AVAIL = 'emblem-ok-symbolic';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const cur = snapshot.currency;
    return balanceSection({
        // DeepSeek is a brand name, kept verbatim, not wrapped for translation.
        title: 'DeepSeek',
        snapshot,
        severity: severity(snapshot),
        // Translators: %s are money amounts (granted credit, topped-up credit).
        subLine: vformat(_('granted %s · topped-up %s'),
            formatMoney(snapshot.granted, cur), formatMoney(snapshot.toppedUp, cur)),
        status: {icon: ICON_AVAIL, text: snapshot.isAvailable ? _('API available') : _('API unavailable')},
    }, meta, theme, _);
}
