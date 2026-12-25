// The desktop widget's geometry and what it draws of a card, kept apart from
// the shell. The geometry is a port of upstream's gnome-extension/widget-model.js.

// The top-left coordinate that puts a box of `size` in `corner` of `area`. A
// margin takes at most the room left; a box larger than the area stays at its
// top or left edge.
export function cornerPosition(area, size, corner, marginX, marginY) {
    const [vertical, horizontal] = corner.split('-');
    const roomX = Math.max(0, area.width - size.width);
    const roomY = Math.max(0, area.height - size.height);
    const dx = Math.min(roomX, Math.max(0, marginX));
    const dy = Math.min(roomY, Math.max(0, marginY));
    return [
        area.x + (horizontal === 'left' ? dx : roomX - dx),
        area.y + (vertical === 'bottom' ? roomY - dy : dy),
    ];
}

// The shell's monitor index for the `widget-monitor` setting: 0 is the primary
// one, n the n-th; one that is not connected falls back to the primary.
export function widgetMonitorIndex(setting, primaryIndex, monitorCount) {
    const index = setting - 1;
    return index >= 0 && index < monitorCount ? index : primaryIndex;
}

// The height of the list layout's scroll area: -1 (Clutter's natural height)
// while the card fits the work area less `marginY` above and below, otherwise
// what the card's fixed `chrome` leaves. The list wins over the margins up to
// `minimum`, but never exceeds the room there is.
export function listScrollHeight(content, chrome, areaHeight, marginY, minimum) {
    const available = Math.max(0, Math.floor(areaHeight - chrome));
    const room = Math.min(available, Math.max(minimum, available - 2 * Math.max(0, marginY)));
    return content <= room ? -1 : room;
}

// The loose rows that belong to the heading above them.
const GROUP_KINDS = new Set(['grouped', 'text']);

// Without the groups that hold `grouped` rows (the Claude Code sessions, which
// name a project), heading and loose lines included.
function withoutGrouped(rows) {
    const out = [];
    for (let i = 0; i < rows.length;) {
        let end = i + 1;
        if (rows[i].kind === 'group-heading') {
            while (end < rows.length && GROUP_KINDS.has(rows[end].kind))
                end++;
        }
        const group = rows.slice(i, end);
        if (!group.some(r => r.kind === 'grouped'))
            out.push(...group);
        i = end;
    }
    return out;
}

// The status line of an HTTP error, without the response body.
function statusOnly(row) {
    return row.kind === 'http-error' ? {...row, lines: []} : row;
}

// The footer of an old reading, marked as the panel marks it.
function markStale(row) {
    return row.kind === 'footer' ? {...row, text: `⏸ ${row.text}`} : row;
}

// The rows of a card model (lib/card-model.js) the widget draws. Without
// `details`, a vendor with usage windows shows only those (and the state of a
// failed refresh); one without any has nothing else to show, so it keeps its
// rows but the sessions.
export function widgetRows(rows, {details, stale = false}) {
    const picked = pickRows(rows, details);
    return stale ? picked.map(markStale) : picked;
}

function pickRows(rows, details) {
    if (details)
        return rows;
    if (!rows.some(r => r.kind === 'window'))
        return withoutGrouped(rows).map(statusOnly);
    return rows
        .filter(r => r.kind === 'window' || r.kind === 'http-error' || r.kind === 'footer')
        .map(r => (r.kind === 'window' ? {...r, trend: null} : statusOnly(r)));
}

// The same for the one-line message of a card with no rows.
export function widgetMessage(row, {details}) {
    return details || !row.brief ? row : {...row, text: row.brief};
}

// The tab to show: `current` while its vendor is still there, else the first.
export function widgetTab(ids, current) {
    return ids.includes(current) ? current : ids[0] ?? null;
}
