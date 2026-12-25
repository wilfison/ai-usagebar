import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {cornerPosition, widgetMonitorIndex} from '../lib/widget-model.js';

// Where the desktop widget's card sits: above the wallpaper and the
// desktop-icon windows, below every other window, in a corner of a monitor's
// work area. The card goes inside a plain container, because Blur my Shell
// adds its blurred actor beside a target, as a child of the same parent: in
// `window_group` itself it ended up inside the card and broke its layout.
export class WidgetPlace {
    // `getPlacement()` answers `{corner, monitor, marginX, marginY}`;
    // `fit(areaHeight, marginY, scale)` lets the card limit its height first.
    constructor(card, getPlacement, fit) {
        this._card = card;
        this._getPlacement = getPlacement;
        this._fit = fit;
        this._idleId = null;

        // At its natural size, whatever a sibling asks of the container.
        card.x_align = Clutter.ActorAlign.START;
        card.y_align = Clutter.ActorAlign.START;
        this.container = new St.Widget({layout_manager: new Clutter.BinLayout()});
        this.container.add_child(card);
        global.window_group.add_child(this.container);
        this._restack();
        this._position();

        card.connectObject('notify::size', () => this.queue(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this.queue(), this);
        global.display.connectObject(
            'workareas-changed', () => this.queue(),
            'restacked', () => this._restack(),
            this);
        // An icon extension's window lands on top with no `restacked` after it.
        global.window_manager.connectObject('map', () => this.queue(), this);
    }

    // Just above the highest desktop window (an icon extension covers the
    // screen with one) or the wallpaper.
    _restack() {
        const group = global.window_group;
        const below = group.get_children().reverse().find(actor =>
            actor instanceof Meta.BackgroundGroup ||
            actor.meta_window?.get_window_type() === Meta.WindowType.DESKTOP) ?? null;
        if (this.container.get_previous_sibling() === below)
            return;
        if (below)
            group.set_child_above_sibling(this.container, below);
        else
            group.set_child_below_sibling(this.container, null);
    }

    // From an idle: an actor must not be moved during an allocation.
    queue() {
        this._idleId ??= GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idleId = null;
            this._restack();
            this._position();
            return GLib.SOURCE_REMOVE;
        });
    }

    _position() {
        const layout = Main.layoutManager;
        // No monitor for a moment while they change.
        if (!layout.primaryMonitor)
            return;
        const {corner, monitor, marginX, marginY} = this._getPlacement();
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const area = layout.getWorkAreaForMonitor(widgetMonitorIndex(monitor, layout.primaryIndex, layout.monitors.length));
        this._fit(area.height, marginY * scale, scale);
        const [, , width, height] = this._card.get_preferred_size();
        this.container.set_position(...cornerPosition(area, {width, height}, corner, marginX * scale, marginY * scale));
    }

    // Takes the card with it.
    destroy() {
        if (this._idleId !== null)
            GLib.Source.remove(this._idleId);
        this._idleId = null;
        this._card.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        global.display.disconnectObject(this);
        global.window_manager.disconnectObject(this);
        this.container.destroy();
    }
}
