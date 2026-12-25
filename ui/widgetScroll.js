import St from 'gi://St';

import {listScrollHeight} from '../lib/widget-model.js';
import {column} from './cardRows.js';

const MIN_HEIGHT = 120;

// What the desktop widget draws under its first header, which stays put: one
// provider in the tabs layout, all of them stacked in the list one. It scrolls
// once the card would outgrow the monitor's work area.
export class WidgetScroll {
    // `sections` are the WidgetSections, the first one's header drawn by the caller.
    constructor(sections) {
        this._height = -1;
        const list = column({x_expand: true, style_class: 'aiusagebar-widget-body aiusagebar-widget-list'});
        sections.forEach((section, i) => {
            if (i > 0) {
                list.add_child(new St.Widget({style_class: 'aiusagebar-widget-separator', x_expand: true}));
                list.add_child(section.header);
            }
            list.add_child(section.body);
        });
        this.actor = new St.ScrollView({
            x_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            child: list,
        });
    }

    toTop() {
        this.actor.vadjustment.value = 0;
    }

    // Caps the scroll area so that `card` fits `areaHeight`. Set only when it
    // moves: every change comes back here through the card's notify::size.
    fit(card, areaHeight, marginY, scale) {
        const width = card.get_theme_node().get_width();
        const [, content] = this.actor.child.get_preferred_height(width);
        const [, current] = this.actor.get_preferred_height(width);
        const [, , , total] = card.get_preferred_size();
        const height = listScrollHeight(content, total - current, areaHeight, marginY, MIN_HEIGHT * scale);
        if (height === this._height)
            return;
        this._height = height;
        this.actor.set_height(height);
    }
}
