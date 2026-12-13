// The active vendor and the poll set, resolved from the config, and the ways
// to select another vendor: a scroll, a click, a new primary vendor. A
// selection is a write to `active-vendor`, whose change comes back as sync().
// Pure: the settings object is injected.
import {
    normalizeActive, cycleVendor, enabledVendors, isPinnedMode, pollVendors,
} from './config-resolve.js';

export class VendorSelection {
    // `readConfig()` reads the settings as they are now.
    constructor({settings, readConfig}) {
        this._settings = settings;
        this._readConfig = readConfig;
        this._activeId = null;
        this._pollIds = [];
    }

    get activeId() {
        return this._activeId;
    }

    get pollIds() {
        return this._pollIds;
    }

    isPolled(id) {
        return this._pollIds.includes(id);
    }

    // Resolves both again; answers the ids that joined the poll set and
    // whether the active vendor moved.
    sync(config) {
        const activeId = normalizeActive(config);
        const pollIds = pollVendors(config);
        const moved = {
            added: pollIds.filter(id => !this.isPolled(id)),
            activeChanged: activeId !== this._activeId,
        };
        this._activeId = activeId;
        this._pollIds = pollIds;
        return moved;
    }

    // A scroll by `delta` (+1 up, -1 down): the vendor it selects, already
    // written, or null when it selects none (pinned, fewer than two vendors).
    cycle(delta) {
        // Read fresh: the last scroll's write is synced from an idle, so
        // `activeId` may still name the vendor before it.
        const config = this._readConfig();
        const enabled = enabledVendors(config);
        if (enabled.length < 2 || isPinnedMode(config))
            return null;
        const active = normalizeActive(config);
        const next = cycleVendor(enabled, active, delta);
        if (next === active)
            return null;
        this._write(next);
        return next;
    }

    // A click selects its vendor at once; the settings write follows.
    focus(id) {
        if (id === null || id === this._activeId)
            return;
        this._activeId = id;
        this._write(id);
    }

    // A primary-vendor change forces active := primary.
    selectPrimary() {
        const primary = this._settings.get_string('primary-vendor');
        if (this._settings.get_string('active-vendor') !== primary)
            this._write(primary);
    }

    _write(id) {
        this._settings.set_string('active-vendor', id);
    }

    destroy() {
        this._settings = null;
    }
}
