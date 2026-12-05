import {closingRows, noWindowsRow} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {WINDOWS} from './windows.js';

export function buildSection(snapshot, meta, ctx) {
    const {_} = ctx;
    const rows = windowRows(WINDOWS, snapshot, ctx);
    if (rows.length === 0)
        rows.push(noWindowsRow(_));

    rows.push(...closingRows(meta, ctx));

    return {title: snapshot.plan, plan: snapshot.plan, rows};
}
