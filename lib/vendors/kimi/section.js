import {vformat} from '../../format.js';
import {closingRows} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {WINDOWS} from './windows.js';

export function buildSection(snapshot, meta, ctx) {
    const {_} = ctx;
    const rows = windowRows(WINDOWS, snapshot, {...ctx, footnote: false});

    rows.push(...closingRows(meta, ctx));

    // Translators: "Kimi" is a brand name, kept verbatim.
    const title = snapshot.plan ? vformat(_('Kimi %s'), snapshot.plan) : 'Kimi';
    return {title, plan: snapshot.plan, rows};
}
