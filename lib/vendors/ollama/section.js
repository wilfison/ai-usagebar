import {vformat, formatMoney} from '../../format.js';
import {closingRows, noWindowsRow} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {planLabel} from './parser.js';
import {WINDOWS} from './windows.js';

const ICON_CREDITS = 'utilities-system-monitor-symbolic';

function creditRows(credits, _) {
    const rows = [
        {kind: 'text', icon: ICON_CREDITS, text: _('Credits'), tone: 'fg'},
        // Translators: "$45.00 remaining of $60.00": the monthly included credits.
        {kind: 'text', text: vformat(_('%s remaining of %s'), formatMoney(credits.balanceUsd), formatMoney(credits.allowanceUsd)), tone: 'dim'},
    ];
    if (credits.purchasedUsd !== null)
        rows.push({kind: 'text', text: vformat(_('Purchased credits: %s'), formatMoney(credits.purchasedUsd)), tone: 'dim'});
    return rows;
}

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const rows = windowRows(WINDOWS, snapshot, {now, theme, _});
    if (rows.length === 0)
        rows.push(noWindowsRow(_));

    if (snapshot.credits)
        rows.push(...creditRows(snapshot.credits, _));

    rows.push(...closingRows(meta, theme, _));

    // Translators: %s is the Ollama plan name from the prefs (e.g. "Pro"), kept verbatim.
    const title = snapshot.plan ? vformat(_('Ollama %s'), snapshot.plan) : planLabel(snapshot);
    return {title, plan: planLabel(snapshot), rows};
}
