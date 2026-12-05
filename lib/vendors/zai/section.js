import {closingRows, noWindowsRow} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {WINDOWS} from './windows.js';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const rows = windowRows(WINDOWS, snapshot, {now, theme, _});
    if (rows.length === 0)
        rows.push(noWindowsRow(_));

    rows.push(...closingRows(meta, theme, _));

    return {title: snapshot.plan, plan: snapshot.plan, rows};
}
