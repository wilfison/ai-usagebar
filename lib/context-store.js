// Every vendor's context readings held in memory: the local sessions its CLI
// keeps and how many of them work or wait. Pure: the scans (`scanSessions`,
// `scanActivity`) and what a change triggers (`onChange`) are injected.
import {noActivity, sameActivity} from './context/activity.js';

export class ContextStore {
    // `isOn()` is read again after every scan: the option may be turned off
    // (or the owner destroyed) while the disk is busy.
    constructor({scanSessions, scanActivity, signal, isCancelled, isOn, onChange}) {
        this._scanSessions = scanSessions;
        this._scanActivity = scanActivity;
        this._signal = signal;
        this._isCancelled = isCancelled;
        this._isOn = isOn;
        this._onChange = onChange;
        this._sessions = new Map();     // vendorId -> last context scan, for adapters with contextSessions
        this._activity = new Map();     // vendorId -> its working and waiting sessions
        this._reads = new Map();        // vendorId -> its newest activity read, so an older one landing late is dropped
        this._rescan = null;
    }

    // Turning the option off hides the readings at once, before any refresh.
    sessions(id) {
        return this._isOn() ? this._sessions.get(id) ?? null : null;
    }

    activity(id) {
        return this._isOn() ? this._activity.get(id) ?? null : null;
    }

    // The reads still in flight go too, so none brings a reading back.
    clear() {
        this._sessions.clear();
        this._activity.clear();
        this._reads.clear();
    }

    _forget(id) {
        this._sessions.delete(id);
        this._activity.delete(id);
        this._reads.delete(id);
    }

    // Activity alone, of all `adapters`; one at a time, so asking again while
    // it runs joins it.
    rescanActivity(adapters, config) {
        this._rescan ??= Promise.all(adapters.map(adapter => this._readActivity(adapter, config)))
            .finally(() => {
                this._rescan = null;
            });
        return this._rescan;
    }

    // Once per refresh, and only while the option is on: an errored entry
    // gets no sessions, and nothing is read from disk when it is off.
    async update(adapter, res, config) {
        const {id} = adapter;
        if (!config.context.enabled || !res.ok) {
            this._forget(id);
            return;
        }
        // Each capability gates its own read: activityDir there, contextSessions here.
        await this._readActivity(adapter, config);
        if (!adapter.contextSessions)
            return;
        try {
            const scan = await this._scanSessions({
                root: config.context.projectsPath,
                modelWindows: config.context.modelWindows,
                defaultWindow: config.context.windowTokens,
                cancellable: this._signal,
            });
            // Turned off mid-scan: the cleared reading stays cleared.
            if (!this._isOn())
                return;
            this._sessions.set(id, scan);
            this._onChange(id);
        } catch (e) {
            if (!this._isCancelled(e))
                console.warn(`ai-usagebar: context scan failed: ${e}`);
        }
    }

    // Never rejects; `onChange` hears only of a count that moved. A refresh and
    // the popup may read at once: only the read started last is kept.
    async _readActivity(adapter, config) {
        const {id} = adapter;
        const dir = adapter.activityDir(config);
        if (dir === null)
            return;
        const read = {};
        this._reads.set(id, read);
        let activity;
        try {
            activity = await this._scanActivity({dir, cancellable: this._signal});
        } catch (e) {
            if (!this._isCancelled(e))
                console.warn(`ai-usagebar: session activity scan failed: ${e}`);
            return;
        }
        if (!this._isOn() || this._reads.get(id) !== read)
            return;
        const before = this._activity.get(id) ?? noActivity();
        this._activity.set(id, activity);
        if (!sameActivity(before, activity))
            this._onChange(id);
    }
}
