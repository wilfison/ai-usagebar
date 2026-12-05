import {vformat, formatMoney} from '../../format.js';
import {closingRows} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {WINDOWS} from './windows.js';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const money = x => formatMoney(x, snapshot.currency);
    // The rows follow the windows present, so each is matched to its budget.
    const budgets = WINDOWS.filter(w => snapshot[w.key]);
    const rows = windowRows(budgets, snapshot, {now, theme, _});
    rows.forEach((row, i) => {
        const {key} = budgets[i];
        // Translators: %s is a monthly budget amount, e.g. "$15.00".
        let detail = vformat(_('of %s'), money(snapshot[`${key}Budget`]));
        if (snapshot[`${key}Payg`])
            detail = `${detail} · ${_('pay-as-you-go on')}`;
        row.subtitle = [detail, row.subtitle].filter(Boolean).join(' · ');
    });
    rows.push(...closingRows(meta, theme, _));
    return {title: 'Mistral', plan: snapshot.plan ?? 'Mistral', rows};
}
