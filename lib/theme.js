const DEFAULT_PALETTE = Object.freeze({
    green: '#2ec27e',
    yellow: '#e5a50a',
    orange: '#ff7800',
    red: '#e01b24',
    blue: '#3584e4',
    dim: '#5c6370',
    fg: '#abb2bf',
    barEmpty: '#3e4451',
    marker: '#77767b',
});

export function defaultTheme() {
    return Object.freeze({...DEFAULT_PALETTE});
}

export function withOverrides(theme, overrides) {
    const merged = {...theme};
    const map = {low: 'green', mid: 'yellow', high: 'orange', critical: 'red'};
    if (overrides) {
        for (const [k, paletteKey] of Object.entries(map)) {
            const v = overrides[k];
            if (v !== null && v !== undefined)
                merged[paletteKey] = v;
        }
    }
    return Object.freeze(merged);
}

const HEX6 = /^#?([0-9a-fA-F]{6})$/;

function parseRgb(s) {
    const m = HEX6.exec(s);
    if (!m)
        return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function pad2hex(n) {
    return n < 16 ? `0${n.toString(16)}` : n.toString(16);
}

export function hexBlend(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string')
        return null;
    const pa = parseRgb(a);
    const pb = parseRgb(b);
    if (!pa || !pb)
        return null;
    const r = Math.floor((pa[0] + pb[0]) / 2);
    const g = Math.floor((pa[1] + pb[1]) / 2);
    const bl = Math.floor((pa[2] + pb[2]) / 2);
    return `#${pad2hex(r)}${pad2hex(g)}${pad2hex(bl)}`;
}

function channel(v) {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

// WCAG relative luminance of a #rrggbb colour, or null when it is not one.
export function luminance(hex) {
    const rgb = typeof hex === 'string' ? parseRgb(hex) : null;
    if (!rgb)
        return null;
    return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

// The popup's card as the default GNOME 51 themes paint it, measured on screen.
export const POPUP_CARD = Object.freeze({dark: '#3f3f42', light: '#ececec'});

// 4.5:1 against that card, as WCAG asks of text.
const TEXT_MIN_LUMINANCE = 4.5 * (luminance(POPUP_CARD.dark) + 0.05) - 0.05;
const TEXT_MAX_LUMINANCE = (luminance(POPUP_CARD.light) + 0.05) / 4.5 - 0.05;

// `hex` mixed towards `end` (0 black, 255 white) until `done(luminance)`.
function mixUntil(hex, end, done) {
    const rgb = typeof hex === 'string' ? parseRgb(hex) : null;
    if (!rgb)
        return hex;
    for (let t = 0; t < 1; t += 0.05) {
        const mixed = `#${rgb.map(v => pad2hex(Math.round(v + (end - v) * t))).join('')}`;
        if (done(luminance(mixed)))
            return t === 0 ? hex : mixed;
    }
    return end === 0 ? '#000000' : '#ffffff';
}

// A severity colour as text on a dark background: the saturated palette
// suits a bar, but its red is too dark to read as small type, so it is
// mixed towards white until it is bright enough. Others pass unchanged.
export function legibleOnDark(hex) {
    return mixUntil(hex, 255, l => l >= TEXT_MIN_LUMINANCE);
}

// On a light one a colour too bright is mixed towards black.
export function legibleOnLight(hex) {
    return mixUntil(hex, 0, l => l <= TEXT_MAX_LUMINANCE);
}
