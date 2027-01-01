import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {gettext as _, ngettext} from 'resource:///org/gnome/shell/extensions/extension.js';

import {panelVendors} from '../lib/config-resolve.js';
import {getAdapter} from '../lib/vendors/registry.js';
import {vendorIconName, vendorLabel, GENERIC_ICON, configuredNames} from '../lib/vendors.js';
import {segmentModel, panelName, nearestSegment, Tone} from '../lib/panel-segments.js';
import {severityColor} from '../lib/severity.js';
import {Mood} from '../lib/mood.js';
import {shownMood} from '../lib/shown-mood.js';
import {mascotIcon} from './extensionIcon.js';

// Panel badge for a vendor: its short code, upper-cased (e.g. "CLD", "GPT");
// a provider named by the user derives it from the configured name.
function vendorTag(id, config) {
    return getAdapter(id).shortCode(config).toUpperCase();
}

function badgeIcon(props) {
    return new St.Icon({
        style_class: 'aiusagebar-vendor-icon',
        icon_size: 16,
        y_align: Clutter.ActorAlign.CENTER,
        ...props,
    });
}

// What the vendor badges (popup headers and panel segments) are drawn from.
export function badgeSignature(config) {
    return `${configuredNames(config).join('|')}|${config.showVendorIcons}`;
}

// One badge + label per panel vendor, inside the indicator's button.
export class PanelSegments {
    // `button` is the panel button, named after what the segments show.
    // `vendorMark(id)` is the vendor's logo as `{gicon, color}`, the colour
    // null for the text colour.
    constructor(button, controller, vendorMark, extensionPath) {
        this._button = button;
        this._controller = controller;
        this._vendorMark = vendorMark;
        this._path = extensionPath;
        this._segments = new Map();     // vendorId -> {box, label, badge, mascot, mood, name, spoken}
        this._signature = '';
        this.actor = new St.BoxLayout({style_class: 'panel-status-menu-box aiusagebar-segments'});
    }

    // [id, {box, label}] pairs, for tools/headless.sh probe.
    entries() {
        return this._segments.entries();
    }

    // The segments are rebuilt only when what they are made of changes: which
    // vendors, their logos, the mascot, or the custom provider's name (its short code).
    _signatureOf(config) {
        return `${panelVendors(config).join(',')}|${badgeSignature(config)}|${config.panelMascot}`;
    }

    maybeRebuild(config) {
        if (this._signatureOf(config) === this._signature)
            return;
        this.rebuild(config);
    }

    rebuild(config) {
        this.actor.destroy_all_children();
        this._segments.clear();
        for (const id of panelVendors(config)) {
            const box = new St.BoxLayout({style_class: 'aiusagebar-segment'});
            const badge = this._badge(id, config);
            box.add_child(badge);
            const mascot = config.panelMascot ? badgeIcon({visible: false}) : null;
            if (mascot)
                box.add_child(mascot);
            const label = new St.Label({text: '', y_align: Clutter.ActorAlign.CENTER, y_expand: true});
            box.add_child(label);
            this.actor.add_child(box);
            this._segments.set(id, {box, label, badge, mascot, mood: null, name: vendorLabel(id, config), spoken: ''});
        }
        // No vendor enabled: the mascot alone, so the button stays there to open the popup.
        if (this._segments.size === 0)
            this.actor.add_child(badgeIcon({gicon: mascotIcon(this._path, Mood.HAPPY, {symbolic: true})}));
        this._signature = this._signatureOf(config);
        this.paintAll();
    }

    // The vendor's logo, or its short code with logos off or for a vendor
    // without a mark of its own.
    _badge(id, config) {
        if (config.showVendorIcons && vendorIconName(id) !== GENERIC_ICON) {
            const {gicon, color} = this._vendorMark(id);
            return badgeIcon({gicon, style: color ? `color: ${color};` : null});
        }
        return new St.Label({
            style_class: 'aiusagebar-panel-tag',
            text: vendorTag(id, config),
            y_align: Clutter.ActorAlign.CENTER,
            y_expand: true,
        });
    }

    paintAll() {
        for (const id of this._segments.keys())
            this._paint(id);
        this._nameButton();
    }

    paint(id) {
        this._paint(id);
        this._nameButton();
    }

    _nameButton() {
        this._button.accessible_name = panelName([...this._segments.values()]);
    }

    _paint(id) {
        const segment = this._segments.get(id);
        if (!segment)
            return;
        const {config, theme} = this._controller;
        const model = segmentModel(this._controller.shownResult(id), {
            adapter: getAdapter(id),
            barFormat: config.barFormat,
            paceArrows: config.showPaceArrows,
            alone: this._segments.size === 1,
            now: new Date(),
        }, _, ngettext);
        const color = model.tone === Tone.SEVERITY ? severityColor(model.severity, theme) : theme.fg;
        // With the popup open the shell highlights the button, and only the
        // button's own text colour is sure to be legible there.
        const inherits = this._button.menu.isOpen;
        segment.label.text = model.text;
        segment.spoken = model.spoken;
        segment.label.set_style(inherits ? null : `color: ${color};`);
        if (segment.mascot)
            this._paintMascot(segment, shownMood(this._controller, [id]));
    }

    // The mascot takes the place of the badge while there is a reading.
    _paintMascot(segment, mood) {
        if (mood === segment.mood)
            return;
        segment.mood = mood;
        if (mood !== null)
            segment.mascot.gicon = mascotIcon(this._path, mood, {symbolic: true});
        segment.mascot.visible = mood !== null;
        segment.badge.visible = mood === null;
    }

    // The vendor of the segment nearest to stage x, or null with none.
    nearest(x) {
        const spans = [...this._segments].map(([id, {box}]) => {
            const [sx] = box.get_transformed_position();
            const [width] = box.get_transformed_size();
            return {id, x: sx, width};
        });
        return nearestSegment(x, spans);
    }

    destroy() {
        this._segments.clear();
    }
}
