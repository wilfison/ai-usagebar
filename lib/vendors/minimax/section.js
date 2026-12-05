import {closingRows} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {WINDOWS} from './windows.js';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const rows = windowRows(WINDOWS, snapshot, {now, theme, _});
    rows.push(...closingRows(meta, theme, _));
    return {title: 'MiniMax', plan: snapshot.plan, rows};
}
