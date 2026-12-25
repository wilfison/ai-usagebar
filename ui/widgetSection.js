import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {legibleOnDark, legibleOnLight} from '../lib/theme.js';
import {widgetMessage, widgetRows} from '../lib/widget-model.js';
import {fillBody, fillMessage, markIncident, planText} from './cardBody.js';
import {column, label} from './cardRows.js';

// One provider on the desktop widget: a header (logo, name, plan and, on the
// first one, the card's buttons) and a body repainted on every render. The
// two are separate actors, as the first header stays put while the rest scrolls.
export class WidgetSection {
    constructor(buttons = []) {
        this._name = '';
        this._brandColor = null;
        this._drawn = null;
        this.rows = [];     // what the body draws, for tools/headless.sh probe

        this._icon = new St.Icon({style_class: 'popup-menu-icon', y_align: Clutter.ActorAlign.CENTER});
        this._label = label('', {styleClass: 'aiusagebar-vendor-name'});
        this.plan = label('', {styleClass: 'aiusagebar-dim', expand: true});
        this.header = new St.BoxLayout({style_class: 'aiusagebar-row', x_expand: true});
        for (const actor of [this._icon, this._label, this.plan, ...buttons])
            this.header.add_child(actor);
        this.body = column({x_expand: true, style_class: 'aiusagebar-widget-body'});
    }

    // Whose usage it shows: the tabs move one section from vendor to vendor.
    setVendor(name, {gicon, color}) {
        this._name = name;
        this._brandColor = color;
        this._icon.gicon = gicon;
    }

    // `view` is the controller's cardView().
    render(view, {details, showPace, dark}) {
        const textColor = color => (color && dark ? legibleOnDark(color) : color && legibleOnLight(color));
        const {model, message, stale, incident, incidentColor} = view;
        markIncident({nameLabel: this._label, icon: this._icon},
            {name: this._name, brandColor: this._brandColor, incident, color: textColor(incidentColor)});
        // It may name an account (OpenRouter's is the key's label).
        this.plan.text = details ? planText(model ? model.title : view.plan, this._name) : '';
        this.rows = model ? widgetRows(model.rows, {details, stale}) : [widgetMessage(message, {details})];
        // Most countdowns stay the same from one minute to the next, and
        // building the rows of every provider takes about a frame.
        const drawn = JSON.stringify([this.rows, showPace, dark]);
        if (drawn === this._drawn)
            return;
        this._drawn = drawn;
        if (model)
            // Offline the old reading comes with no error row: the footer dates it.
            fillBody(this.body, this.rows, {showFooter: stale, showPace, textColor});
        else
            fillMessage(this.body, this.rows[0], textColor);
    }
}
