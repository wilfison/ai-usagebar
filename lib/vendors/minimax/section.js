import {closingRows, pacedWindowRow, ICON_SESSION, ICON_WEEKLY} from '../section-common.js';
import {windowLabels} from './parser.js';

const ICON_VIDEO = 'camera-video-symbolic';

export function buildSection(snapshot, meta, now, theme, _ = (s) => s) {
    const labels = windowLabels(_);
    const rows = [];
    for (const [field, icon] of [['session', ICON_SESSION], ['weekly', ICON_WEEKLY], ['videoSession', ICON_VIDEO], ['videoWeekly', ICON_VIDEO]]) {
        const w = snapshot[field];
        if (w)
            rows.push(pacedWindowRow({icon, title: labels[field], pct: w.utilizationPct, resetsAt: w.resetsAt, windowMs: w.windowMs, now, theme, _}));
    }
    rows.push(...closingRows(meta, theme, _));
    return {title: 'MiniMax', plan: snapshot.plan, rows};
}
