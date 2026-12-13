// The settings' `changed` signal, sorted: a secret moved, the primary vendor
// changed, and every key but the secrets' handed over once per main-loop turn
// (a reset writes them all), from an idle. Pure: the settings object and the timers are injected.
import {KEYRING_SECRETS, KEYRING_REVISION} from './secrets.js';

export class SettingsWatch {
    // `onSecrets()` and `onPrimary()` run at once, `onKeys(keys)` from the idle.
    constructor({settings, timers, onSecrets, onPrimary, onKeys}) {
        this._settings = settings;
        this._timers = timers;
        this._onSecrets = onSecrets;
        this._onPrimary = onPrimary;
        this._onKeys = onKeys;
        this._keys = new Set();
        this._idleId = null;
        this._handlerId = settings.connect('changed', (_s, key) => this._onChanged(key));
    }

    _onChanged(key) {
        if (key === KEYRING_SECRETS || key === KEYRING_REVISION) {
            this._onSecrets();
            return;
        }
        if (key === 'primary-vendor')
            this._onPrimary();
        this._keys.add(key);
        this._idleId ??= this._timers.idle(() => {
            this._idleId = null;
            const keys = [...this._keys];
            this._keys.clear();
            this._onKeys(keys);
            return false;
        });
    }

    destroy() {
        this._settings.disconnect(this._handlerId);
        if (this._idleId !== null)
            this._timers.remove(this._idleId);
        this._idleId = null;
        this._keys.clear();
        this._settings = null;
    }
}
