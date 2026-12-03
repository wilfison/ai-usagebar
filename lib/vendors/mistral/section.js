import {vformat, formatMoney} from '../../format.js';
import {closingRows, pacedWindowRow, ICON_SESSION, ICON_WEEKLY} from '../section-common.js';
import {budgetLabels} from './parser.js';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const labels = budgetLabels(_);
    const rows = [];
    const money = x => formatMoney(x, snapshot.currency);
    const budgetRow = (key, icon, win, amount, payg) => {
        const row = pacedWindowRow({icon, title: labels[key], pct: win.utilizationPct, resetsAt: win.resetsAt, windowMs: null, now, theme, _});
        // Translators: %s is a monthly budget amount, e.g. "$15.00".
        let detail = vformat(_('of %s'), money(amount));
        if (payg)
            detail = `${detail} · ${_('pay-as-you-go on')}`;
        row.subtitle = [detail, row.subtitle].filter(Boolean).join(' · ');
        return row;
    };
    if (snapshot.api)
        rows.push(budgetRow('api', ICON_SESSION, snapshot.api, snapshot.apiBudget, snapshot.apiPayg));
    rows.push(budgetRow('vibe', ICON_WEEKLY, snapshot.vibe, snapshot.vibeBudget, snapshot.vibePayg));
    rows.push(...closingRows(meta, theme, _));
    return {title: 'Mistral', plan: snapshot.plan ?? 'Mistral', rows};
}
