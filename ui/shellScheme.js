import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {rgbToHex} from '../lib/color.js';
import {luminance} from '../lib/theme.js';

// Whether the shell theme is dark, for everything drawn as a shell menu. It is
// measured on a menu of the shell's own: `Main.getStyleVariant()` reads only
// `color-scheme`, which a user theme need not follow, and a probe actor with
// the menu's class would be blurred by Blur my Shell.
export class ShellScheme {
    // `onChange()` runs when the theme changed, after its styles are in place.
    constructor(onChange = () => {}) {
        this._dark = null;
        const reset = () => {
            this._dark = null;
            onChange();
        };
        St.ThemeContext.get_for_stage(global.stage).connectObject('changed', reset, this);
        // Blur my Shell recolours the menus through classes it sets here.
        Main.layoutManager.uiGroup.connectObject('notify::style-class', reset, this);
    }

    // Dark when the menu's foreground is light.
    get isDark() {
        this._dark ??= this._measure();
        return this._dark;
    }

    _measure() {
        const {quickSettings, dateMenu} = Main.panel.statusArea;
        const box = (quickSettings ?? dateMenu)?.menu.box;
        if (!box)
            return true;
        const fg = box.get_theme_node().get_foreground_color();
        return luminance(rgbToHex(fg.red / 255, fg.green / 255, fg.blue / 255)) > 0.5;
    }

    destroy() {
        St.ThemeContext.get_for_stage(global.stage).disconnectObject(this);
        Main.layoutManager.uiGroup.disconnectObject(this);
    }
}
