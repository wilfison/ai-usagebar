// The config as last applied, and what derives from it alone: the theme and
// the enabled vendors. Pure: the settings are injected.
import {readConfig} from './config.js';
import {enabledVendors} from './config-resolve.js';
import {defaultTheme, withOverrides} from './theme.js';

export class LiveConfig {
    // `getSettings()` answers the settings with the keyring's secrets on them.
    constructor(getSettings) {
        this._getSettings = getSettings;
        this.update();
    }

    get current() {
        return this._current;
    }

    get theme() {
        return this._theme;
    }

    enabledIds() {
        return enabledVendors(this._current);
    }

    // The settings as they are now, which may be ahead of `current`.
    read() {
        return readConfig(this._getSettings());
    }

    update() {
        this._current = this.read();
        this._theme = withOverrides(defaultTheme(), this._current.colors);
    }
}
