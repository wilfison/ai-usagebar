import {legibleOnDark} from '../lib/theme.js';
import {buildRow, buildTextLine, column} from './cardRows.js';

// What the popup's card (vendorSection.js) and the desktop widget draw alike.

// A heading and the loose lines under it read as one block, set tighter than
// the metrics around it. A heading or a spacer starts a new one.
const LOOSE_KINDS = new Set(['text', 'group-heading', 'grouped']);
const BLOCK_BREAKS = new Set(['group-heading', 'spacer']);

function addBlock(body) {
    const block = column({x_expand: true, style_class: 'aiusagebar-block'});
    body.add_child(block);
    return block;
}

// Replaces the children of `body` with the rows of a section model. The footer
// is drawn after a failed refresh, or when the caller asks (`showFooter`).
export function fillBody(body, rows, {showFooter = false, ...opts}) {
    body.destroy_all_children();
    // After a failed refresh the card is older than the popup footer says.
    const footer = showFooter || rows.some(r => r.kind === 'http-error');

    let block = null;
    for (const r of rows) {
        if (BLOCK_BREAKS.has(r.kind))
            block = null;
        const widget = r.kind === 'footer' && !footer ? null : buildRow(r, opts);
        if (!widget)
            continue;
        if (LOOSE_KINDS.has(r.kind)) {
            block ??= addBlock(body);
            block.add_child(widget);
        } else {
            block = null;
            body.add_child(widget);
        }
    }
}

// The same with one text row (loading, no data, an error).
export function fillMessage(body, textRow, textColor) {
    body.destroy_all_children();
    body.add_child(buildTextLine(textRow, {textColor}));
}

// The plan beside a vendor's name; one that only repeats the name is left out.
export function planText(plan, name) {
    const text = plan ?? '';
    return text.toLowerCase() === name.toLowerCase() ? '' : text;
}

// Marks a header under a status page incident: its colour on the name and the
// logo, over the brand colour, and a sign after the name. Null clears them.
export function markIncident({nameLabel, icon}, {name, brandColor, incident, color}) {
    const tone = incident && color ? color : null;
    nameLabel.text = incident ? `${name} ▲` : name;
    nameLabel.set_style(tone ? `color: ${tone};` : null);
    tintIcon(icon, tone ?? brandColor);
}

export function tintIcon(icon, color) {
    icon.set_style(color ? `color: ${color};` : null);
}

// Palette colours are tuned for bars; as text on a dark background they are
// brightened until readable. A light one keeps them as they are.
export function textColorOn(dark) {
    return color => (color && dark ? legibleOnDark(color) : color);
}
