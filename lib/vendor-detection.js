// When the credential detection (lib/detect.js) runs: once before the first
// poll, and again in the same session once every setting was reset.
// Pure: the settings object, the SecretReader and the pass are injected.
import {DETECT_REVISION_KEY} from './detect.js';
import {warnOnFailure} from './log.js';

export class VendorDetection {
    // `detectVendors(settings, isUnread)` is one pass: `settings` see the
    // keyring's secrets, `isUnread(key)` names the ones it could not hand over.
    constructor({settings, secrets, detectVendors}) {
        this._settings = settings;
        this._secrets = secrets;
        this._detectVendors = detectVendors;
        this._last = Promise.resolve();
        this._destroyed = false;
    }

    // One pass at a time, as each writes what the next one reads. Never rejects.
    run() {
        this._last = this._last.then(() => {
            return this._destroyed ? null : this._detectVendors(this._secrets.view(), key => this._secrets.isUnread(key));
        }).catch(warnOnFailure('vendor detection'));
        return this._last;
    }

    // A reset turns every vendor off and forgets the keys, its last write being
    // the revision. Before the first read of the keyring the pass is still to come.
    onKeys(keys) {
        if (!keys.includes(DETECT_REVISION_KEY) || this._settings.get_int(DETECT_REVISION_KEY) !== 0)
            return;
        this._secrets.reload().then(read => read && this.run()).catch(warnOnFailure('keyring read'));
    }

    destroy() {
        this._destroyed = true;
        this._settings = null;
    }
}
