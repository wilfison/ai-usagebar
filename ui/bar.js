import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {fillSegments} from '../lib/pace-fill.js';

const MARKER_W = 2;

// A fill (usage) bar whose children are sized from the *allocated* width every
// layout pass. Reading `.width` on a notify signal is unreliable here: the
// track is x_expand, so its allocation grows past the preferred width without
// emitting notify::width, which would leave the fill sized to the smaller
// preferred width.
const Bar = GObject.registerClass(
class AiUsageBar extends St.Widget {
    _init(name, fraction, markerFraction, color, overColor) {
        super._init({
            style_class: 'aiusagebar-bar',
            x_expand: true,
            accessible_role: Atk.Role.LEVEL_BAR,
            accessible_name: name,
            layout_manager: new Clutter.FixedLayout(),
        });
        this._fraction = fraction;
        this._markerFraction = markerFraction;

        this._fill = new St.Widget({style_class: 'aiusagebar-bar-fill'});
        if (color)
            this._fill.set_style(`background-color: ${color};`);
        this.add_child(this._fill);

        // A second fill segment painted past the marker in the pace colour, so
        // the stretch that overshoots the expected pace stands out. Built only
        // when both a marker and a pace colour are present.
        this._overFill = null;
        if (markerFraction !== null && overColor) {
            this._overFill = new St.Widget({style_class: 'aiusagebar-bar-fill'});
            this._overFill.set_style(`background-color: ${overColor};`);
            this.add_child(this._overFill);
        }

        this._marker = null;
        // A numeric 0 is a valid marker position (window just reset); only
        // null/undefined means "no marker".
        if (markerFraction !== null) {
            this._marker = new St.Widget({style_class: 'aiusagebar-bar-marker'});
            this.add_child(this._marker);
        }
    }

    vfunc_allocate(box) {
        this.set_allocation(box);

        const w = box.get_width();
        const h = box.get_height();
        const seg = fillSegments(this._fraction, this._markerFraction, w, MARKER_W);

        const fillBox = new Clutter.ActorBox();
        fillBox.set_origin(0, 0);
        fillBox.set_size(this._overFill ? seg.baseW : seg.fillW, h);
        this._fill.allocate(fillBox);

        if (this._overFill) {
            const overBox = new Clutter.ActorBox();
            overBox.set_origin(seg.markerX, 0);
            overBox.set_size(seg.overW, h);
            this._overFill.allocate(overBox);
        }

        if (this._marker) {
            const markerBox = new Clutter.ActorBox();
            markerBox.set_origin(seg.markerX, 0);
            markerBox.set_size(MARKER_W, h);
            this._marker.allocate(markerBox);
        }
    }
});

// `name` is what a screen reader says for it.
export function makeBar(name, pct, {color = null, elapsedPct = null, overColor = null} = {}) {
    // fillSegments() clamps both fractions.
    return new Bar(name, pct / 100, typeof elapsedPct === 'number' ? elapsedPct / 100 : null, color, overColor);
}
