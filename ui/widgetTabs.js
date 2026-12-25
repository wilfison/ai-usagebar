import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {label} from './cardRows.js';

const SCROLL_STEP = 40;

// The desktop widget's strip of tabs, one per provider. It scrolls sideways
// under the wheel when they do not fit, with no bar drawn.
export class WidgetTabs {
    // `vendors` is a list of `{id, name}`; `onSelect(id)` runs on a click.
    constructor(vendors, onSelect) {
        this.buttons = new Map();   // vendorId -> St.Button
        const strip = new St.BoxLayout({style_class: 'aiusagebar-widget-tabs'});
        for (const {id, name} of vendors) {
            const text = label(name);
            // Whole names: the strip scrolls instead of cutting them short.
            text.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            const tab = new St.Button({style_class: 'aiusagebar-widget-tab', child: text, can_focus: true, track_hover: true});
            tab.accessible_name = name;
            tab.connect('clicked', () => onSelect(id));
            strip.add_child(tab);
            this.buttons.set(id, tab);
        }
        this.actor = new St.ScrollView({
            style_class: 'aiusagebar-widget-strip',
            x_expand: true,
            hscrollbar_policy: St.PolicyType.EXTERNAL,
            vscrollbar_policy: St.PolicyType.NEVER,
            child: strip,
            reactive: true,
        });
        // St only moves the horizontal adjustment under a horizontal wheel.
        this.actor.connect('scroll-event', (_actor, event) => this._onScroll(event));
    }

    _onScroll(event) {
        const steps = {
            [Clutter.ScrollDirection.UP]: -1,
            [Clutter.ScrollDirection.DOWN]: 1,
            [Clutter.ScrollDirection.SMOOTH]: event.get_scroll_delta().reduce((sum, d) => sum + d, 0),
        }[event.get_scroll_direction()];
        if (steps === undefined)
            return Clutter.EVENT_PROPAGATE;
        this.actor.hadjustment.value += steps * SCROLL_STEP;
        return Clutter.EVENT_STOP;
    }

    select(id) {
        for (const [tabId, tab] of this.buttons)
            tab.checked = tabId === id;
    }
}
