import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {usedText} from '../lib/vendors/section-common.js';
import {makeBar} from './bar.js';
import {sparkline} from './sparkline.js';

export function label(text, opts = null) {
    const props = {text, y_align: Clutter.ActorAlign.CENTER};
    if (opts?.styleClass)
        props.style_class = opts.styleClass;
    const l = new St.Label(props);
    if (opts?.expand)
        l.x_expand = true;
    if (opts?.align)
        l.x_align = opts.align;
    if (opts?.wrap) {
        l.x_expand = true;
        l.clutter_text.line_wrap = true;
        l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    }
    if (opts?.color)
        l.set_style(`color: ${opts.color};`);
    return l;
}

function makeIcon(name, dim = false) {
    return new St.Icon({
        icon_name: name,
        style_class: dim ? 'popup-menu-icon aiusagebar-dim' : 'popup-menu-icon',
        y_align: Clutter.ActorAlign.CENTER,
    });
}

// St.BoxLayout lost `vertical` in GNOME 51 and only gained `orientation` in
// 48; the layout manager's own property is there on every supported version.
export function column(props) {
    const box = new St.BoxLayout(props);
    box.layout_manager.orientation = Clutter.Orientation.VERTICAL;
    return box;
}

export function row() {
    return new St.BoxLayout({style_class: 'aiusagebar-row', x_expand: true});
}

function metric() {
    return column({x_expand: true, style_class: 'aiusagebar-metric'});
}

// The title on the left and, when there is one, a short value on the right.
function metricHead(title, trailing, trailingOpts, titleClass = 'aiusagebar-metric-title') {
    const head = row();
    head.add_child(label(title, {styleClass: titleClass, expand: true}));
    if (trailing)
        head.add_child(label(trailing, trailingOpts));
    return head;
}

function buildWindowRow(model, {showPace, textColor}) {
    const m = metric();
    m.add_child(metricHead(model.title, model.paceAlert, {
        styleClass: 'aiusagebar-metric-detail',
        color: textColor(model.paceColor ?? model.color),
    }));

    const marker = showPace ? model.elapsedPct ?? null : null;
    const overColor = marker !== null ? model.paceColor ?? null : null;
    m.add_child(makeBar(`${model.title}: ${model.usedText}`, model.pct, {color: model.color, elapsedPct: marker, overColor}));

    const detail = row();
    detail.add_child(label(model.usedText, {styleClass: 'aiusagebar-metric-value', color: textColor(model.color)}));
    if (model.subtitle) {
        // Ellipsized rather than widening the popup: a custom metric's
        // footnote travels in the subtitle.
        detail.add_child(label(model.subtitle, {
            styleClass: 'aiusagebar-dim aiusagebar-metric-detail', expand: true, align: Clutter.ActorAlign.END,
        }));
    }
    m.add_child(detail);

    const trend = Boolean(model.trend);
    // Beside a sparkline the footnote wraps instead of being cut short: the
    // popup's width is fixed and the projection sits at its end.
    const footnote = model.paceFootnote
        ? label(model.paceFootnote, {styleClass: 'aiusagebar-dim aiusagebar-metric-detail', wrap: trend})
        : null;
    if (trend) {
        const line = row();
        if (footnote)
            line.add_child(footnote);
        line.add_child(sparkline(model.trend));
        m.add_child(line);
    } else if (footnote) {
        m.add_child(footnote);
    }
    return m;
}

function buildGaugeRow(model, {textColor}) {
    const m = metric();
    m.add_child(metricHead(model.title, model.value, {
        styleClass: 'aiusagebar-metric-value',
        color: textColor(model.color),
    }));
    if (typeof model.pct === 'number')
        m.add_child(makeBar(`${model.title}: ${usedText(model.pct, _)}`, model.pct, {color: model.color}));
    if (model.subLine)
        m.add_child(label(model.subLine, {styleClass: 'aiusagebar-dim aiusagebar-metric-detail', wrap: true}));
    return m;
}

// Wraps rather than widening the popup: text rows carry free-form strings
// (reset titles, user formats) that the popup's max-width must hold.
export function buildTextLine(model, {textColor, withAction = line => line}) {
    const dim = model.tone === 'dim';
    const line = row();
    if (model.icon)
        line.add_child(makeIcon(model.icon, dim && !model.color));
    const text = label(model.text, {
        color: textColor(model.color),
        styleClass: dim && !model.color ? 'aiusagebar-dim' : null,
        wrap: true,
    });
    let content = text;
    if (model.subtitle) {
        content = column({x_expand: true});
        content.add_child(text);
        content.add_child(label(model.subtitle, {styleClass: 'aiusagebar-dim aiusagebar-metric-detail', wrap: true}));
    }
    line.add_child(content);
    return withAction(line, model);
}

function buildGroupedRow(model) {
    const r = column({x_expand: true, style_class: 'aiusagebar-grouped-row'});
    r.add_child(metricHead(model.label, model.valueText, null, 'aiusagebar-dim'));

    const bar = makeBar(`${model.label}: ${model.valueText}`, model.pct, {color: model.color});
    bar.add_style_class_name('aiusagebar-grouped-bar');
    bar.set_style(`background-color: ${model.trackColor};`);
    r.add_child(bar);

    if (model.detail)
        r.add_child(label(model.detail, {styleClass: 'aiusagebar-dim aiusagebar-grouped-detail', wrap: true}));
    return r;
}

function buildHttpError(model, {withAction = line => line}) {
    const block = metric();
    const head = row();
    if (model.icon)
        head.add_child(makeIcon(model.icon));
    head.add_child(label(model.status, {wrap: true}));
    block.add_child(withAction(head, model));
    for (const line of model.lines)
        block.add_child(label(line, {styleClass: 'aiusagebar-dim'}));
    return block;
}

const BUILDERS = {
    'window': buildWindowRow,
    'gauge': buildGaugeRow,
    'text': buildTextLine,
    'group-heading': model => label(model.label, {styleClass: 'aiusagebar-dim aiusagebar-group-heading'}),
    'grouped': buildGroupedRow,
    'http-error': buildHttpError,
    'footer': model => label(model.text, {styleClass: 'aiusagebar-dim aiusagebar-metric-detail'}),
};

// The widget of one section row, or null for a kind that draws nothing.
// `textColor` maps a palette colour to one legible as text on the popup;
// `withAction(line, model)`, if any, answers a text or error line with what it can
// be used for (`copyText`, `url`).
export function buildRow(model, opts) {
    return BUILDERS[model.kind]?.(model, opts) ?? null;
}
