import {vformat} from '../../format.js';
import {closingRows} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {WINDOWS} from './windows.js';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const rows = windowRows(WINDOWS, snapshot, {now, theme, _, footnote: false});

    rows.push(...closingRows(meta, theme, _));

    // Translators: "Kimi" is a brand name, kept verbatim.
    const title = snapshot.plan ? vformat(_('Kimi %s'), snapshot.plan) : 'Kimi';
    return {title, plan: snapshot.plan, rows};
}
