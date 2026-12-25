import {enabledVendors} from '../lib/config-resolve.js';
import {fillMessage} from './cardBody.js';
import {column} from './cardRows.js';
import {emptyTexts} from './emptyState.js';
import {ShellScheme} from './shellScheme.js';
import {Tooltip} from './tooltip.js';
import {WidgetPlace} from './widgetPlace.js';

// The usage card on the desktop: a second view of the extension's Controller
// (lib/controller.js), beside the panel indicator and independent of it. It
// exists only while `desktop-widget` is on. It has no onSync: the controller
// always calls onRepaint right after.
export class DesktopWidget {
    constructor(controller, openPreferences, extensionPath) {
        this._controller = controller;
        this._openPreferences = openPreferences;
        this._extensionPath = extensionPath;
        this._tooltip = new Tooltip();
        this._scheme = new ShellScheme(() => this.onRepaint());
        // Reactive, so a click on it does not reach the desktop below.
        this._card = column({style_class: 'aiusagebar-widget', reactive: true});
        this._paint();
        this._place = new WidgetPlace(this._card, () => controller.config.desktopWidget);
        controller.attach(this);
    }

    onVendorChanged() {
        this._paint();
    }

    onRepaint() {
        this._paint();
        this._place.queue();
    }

    _paint() {
        const dark = this._scheme.isDark;
        this._card.set_style_class_name(`aiusagebar-widget ${dark ? 'aiusagebar-widget-dark' : 'aiusagebar-widget-light'}`);
        const [id] = enabledVendors(this._controller.config);
        const message = id ? this._controller.cardView(id).message : {kind: 'text', text: emptyTexts().title};
        fillMessage(this._card, message ?? {kind: 'text', text: id}, color => color);
    }

    destroy() {
        this._controller.detach(this);
        this._scheme.destroy();
        this._place.destroy();
        this._tooltip.destroy();
    }
}
