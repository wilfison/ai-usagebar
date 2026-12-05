import {closingRows} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {WINDOWS} from './windows.js';

export function buildSection(snapshot, meta, ctx) {
    const rows = windowRows(WINDOWS, snapshot, ctx);
    rows.push(...closingRows(meta, ctx));
    return {title: 'MiniMax', plan: snapshot.plan, rows};
}
