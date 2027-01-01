import system from 'system';
import GLib from 'gi://GLib';

import {rgbToHex} from '../../lib/color.js';
import {
    defaultTheme, withOverrides, hexBlend, luminance, legibleOnDark, legibleOnLight, POPUP_CARD,
} from '../../lib/theme.js';
import {describe, it, assertEqual, assertDeepEqual, assertThrows, summary} from '../_assert.js';
import {readText} from '../_harness.js';

const ratio = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);

describe('defaultTheme', () => {
    it('exposes exactly the 9 expected keys', () => {
        const t = defaultTheme();
        const keys = Object.keys(t).sort();
        assertDeepEqual(
            keys,
            ['barEmpty', 'blue', 'dim', 'fg', 'green', 'marker', 'orange', 'red', 'yellow']
        );
    });

    it('matches the default palette byte-for-byte', () => {
        const t = defaultTheme();
        assertEqual(t.green, '#2ec27e');
        assertEqual(t.yellow, '#e5a50a');
        assertEqual(t.orange, '#ff7800');
        assertEqual(t.red, '#e01b24');
        assertEqual(t.blue, '#3584e4');
        assertEqual(t.dim, '#5c6370');
        assertEqual(t.fg, '#abb2bf');
        assertEqual(t.barEmpty, '#3e4451');
        assertEqual(t.marker, '#77767b');
    });

    it('is frozen', () => {
        const t = defaultTheme();
        assertThrows(() => { t.green = '#000000'; }, 'expected mutation of frozen theme to throw');
    });
});

describe('withOverrides', () => {
    it('mid maps to yellow', () => {
        const before = defaultTheme();
        const after = withOverrides(before, {mid: '#abcdef'});
        assertEqual(after.yellow, '#abcdef');
        // original unchanged
        assertEqual(before.yellow, '#e5a50a');
    });

    it('low/mid/high/critical map to green/yellow/orange/red', () => {
        const t = withOverrides(defaultTheme(), {
            low: '#111111',
            mid: '#222222',
            high: '#333333',
            critical: '#444444',
        });
        assertEqual(t.green, '#111111');
        assertEqual(t.yellow, '#222222');
        assertEqual(t.orange, '#333333');
        assertEqual(t.red, '#444444');
    });

    it('ignores null and undefined fields', () => {
        const before = defaultTheme();
        const after = withOverrides(before, {low: null, high: undefined, critical: '#000000'});
        assertEqual(after.green, before.green);
        assertEqual(after.orange, before.orange);
        assertEqual(after.red, '#000000');
    });

    it('returns a frozen palette', () => {
        const t = withOverrides(defaultTheme(), {mid: '#abcdef'});
        assertThrows(() => { t.yellow = '#000000'; });
    });

    it('no overrides arg returns a fresh palette equal to input', () => {
        const before = defaultTheme();
        const after = withOverrides(before);
        assertEqual(after.green, before.green);
        assertEqual(after.barEmpty, before.barEmpty);
    });
});

describe('hexBlend', () => {
    it('#000000 + #ffffff → #7f7f7f', () => {
        assertEqual(hexBlend('#000000', '#ffffff'), '#7f7f7f');
    });

    it('#ff0000 + #0000ff → #7f007f', () => {
        assertEqual(hexBlend('#ff0000', '#0000ff'), '#7f007f');
    });

    it('strips optional leading #', () => {
        assertEqual(hexBlend('000000', 'ffffff'), '#7f7f7f');
    });

    it('non-hex input returns null', () => {
        assertEqual(hexBlend('not-hex', '#000000'), null);
    });

    it('wrong length returns null', () => {
        assertEqual(hexBlend('#ff00', '#000000'), null);
        assertEqual(hexBlend('#fff', '#000000'), null);
    });

    it('non-string input returns null', () => {
        assertEqual(hexBlend(null, '#000000'), null);
        assertEqual(hexBlend('#000000', undefined), null);
    });
});

describe('indicator color resolution (config.colors)', () => {
    // Mirrors LiveConfig.update(): withOverrides(defaultTheme(),
    // config.colors), where config.colors is the {low,mid,high,critical} map
    // readConfig() produces (each value a hex string or null when unset).
    it('a colors map resolves each tier to its override', () => {
        const colors = {low: '#101010', mid: '#202020', high: '#303030', critical: '#404040'};
        const t = withOverrides(defaultTheme(), colors);
        assertEqual(t.green, '#101010');
        assertEqual(t.yellow, '#202020');
        assertEqual(t.orange, '#303030');
        assertEqual(t.red, '#404040');
    });

    it('null tiers fall back to the One-Dark default', () => {
        const def = defaultTheme();
        const colors = {low: null, mid: null, high: null, critical: '#ff00ff'};
        const t = withOverrides(def, colors);
        assertEqual(t.green, def.green);
        assertEqual(t.yellow, def.yellow);
        assertEqual(t.orange, def.orange);
        assertEqual(t.red, '#ff00ff');
    });

    it('an all-null map equals the default palette', () => {
        const def = defaultTheme();
        const t = withOverrides(def, {low: null, mid: null, high: null, critical: null});
        assertEqual(t.green, def.green);
        assertEqual(t.yellow, def.yellow);
        assertEqual(t.orange, def.orange);
        assertEqual(t.red, def.red);
    });
});

describe('luminance', () => {
    it('black is 0 and white is 1', () => {
        assertEqual(luminance('#000000'), 0);
        assertEqual(Math.round(luminance('#ffffff') * 1000), 1000);
    });
    it('not a colour → null', () => {
        assertEqual(luminance('red'), null);
        assertEqual(luminance(null), null);
    });
});

describe('legibleOnDark', () => {
    const t = defaultTheme();

    it('brightens the default red, keeping it red', () => {
        const red = legibleOnDark(t.red);
        assertEqual(red === t.red, false);
        assertEqual(luminance(red) >= 0.32, true);
        const [r, g, b] = [1, 3, 5].map(i => parseInt(red.slice(i, i + 2), 16));
        assertEqual(r > g && r > b, true);
    });
    it('leaves the colours that already read well', () => {
        for (const key of ['green', 'yellow'])
            assertEqual(legibleOnDark(t[key]), t[key]);
    });
    it('a custom colour too dark to read is brightened too', () =>
        assertEqual(luminance(legibleOnDark('#400000')) >= 0.32, true));
    it('passes through what is not a #rrggbb colour', () => {
        assertEqual(legibleOnDark('red'), 'red');
        assertEqual(legibleOnDark(null), null);
    });
});

describe('legibleOnLight', () => {
    const t = defaultTheme();

    it('darkens what is too bright, keeping its hue', () => {
        const [r, g, b] = [1, 3, 5].map(i => parseInt(legibleOnLight(t.green).slice(i, i + 2), 16));
        assertEqual(g > r && g > b, true);
    });
    it('leaves a colour that already reads well', () => assertEqual(legibleOnLight('#800000'), '#800000'));
    it('passes through what is not a #rrggbb colour', () => {
        assertEqual(legibleOnLight('red'), 'red');
        assertEqual(legibleOnLight(null), null);
    });
});

describe("severity colours as text on the popup's card", () => {
    const t = defaultTheme();
    for (const [variant, legible] of [['dark', legibleOnDark], ['light', legibleOnLight]]) {
        for (const key of ['green', 'yellow', 'orange', 'red']) {
            it(`${key} on the ${variant} card reads at 4.5:1`, () =>
                assertEqual(ratio(luminance(legible(t[key])), luminance(POPUP_CARD[variant])) >= 4.5, true));
        }
    }
});

// The card's own colours, read from the stylesheet and laid over the two
// extreme wallpapers.
describe('the desktop widget is legible over any wallpaper', () => {
    const css = readText(GLib.build_filenamev([GLib.get_current_dir(), 'stylesheet.css']));
    const rgba = (variant, prop, inner = '') => {
        const rule = new RegExp(`\\.aiusagebar-widget-${variant} ${inner}\\{([^}]*)\\}`, 'u').exec(css)[1];
        return new RegExp(`(?:^|\\s)${prop}: rgba\\(([^)]*)\\)`, 'u').exec(rule)[1].split(',').map(Number);
    };
    const over = ([r, g, b, a], back) => [r, g, b].map((v, i) => v * a + back[i] * (1 - a));
    const lum = rgb => luminance(rgbToHex(...rgb.map(v => v / 255)));
    const theme = defaultTheme();

    for (const [variant, legible] of [['dark', legibleOnDark], ['light', legibleOnLight]]) {
        for (const wallpaper of [0, 255]) {
            const card = over(rgba(variant, 'background-color'), [wallpaper, wallpaper, wallpaper]);
            const text = over(rgba(variant, 'color'), card);
            const dim = over(rgba(variant, 'color', '\\.aiusagebar-dim '), card);
            it(`${variant} over ${wallpaper}: text, dimmed text and severity colours`, () => {
                assertEqual(ratio(lum(text), lum(card)) >= 4.5, true, 'text');
                assertEqual(ratio(lum(dim), lum(card)) >= 4.5, true, 'dimmed text');
                for (const key of ['green', 'yellow', 'orange', 'red'])
                    assertEqual(ratio(luminance(legible(theme[key])), lum(card)) >= 3, true, key);
            });
        }
    }
});

system.exit(summary());
