// Every vendor's usage trend held in memory, and the chain that reads,
// records and writes it. Pure: the disk (`load`, `save`), the samples
// (`rowsOf`) and what a change triggers (`onChange`) are injected.
import {warnOnFailure} from './log.js';
import {emptyTrend, pruneTrend, recordTrend} from './trend.js';

export class TrendStore {
    // `isOn()` is read again after every await: the option may be turned off
    // (or the owner destroyed) while the disk is busy.
    constructor({load, save, rowsOf, isOn, onChange = () => {}, now = () => new Date()}) {
        this._load = load;
        this._save = save;
        this._rowsOf = rowsOf;
        this._isOn = isOn;
        this._onChange = onChange;
        this._now = now;
        this._trends = new Map();   // vendorId -> trend history
        this._chains = new Map();   // vendorId -> tail of its read/record/write chain
        this._destroyed = false;
    }

    get(id) {
        return this._trends.get(id) ?? null;
    }

    // A fresh `snapshot` adds a sample; without one (a cached or stale
    // result, the option just turned on) the history is only loaded, once, so
    // the line is back right after a shell restart. Chained per vendor so two
    // writes of the same file never interleave. Resolves when this step is done.
    update(id, snapshot = null) {
        if (!snapshot && this._trends.has(id))
            return this._chains.get(id) ?? Promise.resolve();
        const tail = this._chains.get(id) ?? Promise.resolve();
        const next = tail.then(() => this._step(id, snapshot))
            .catch(warnOnFailure('usage trend'));
        this._chains.set(id, next);
        return next;
    }

    // Turning the option on draws the saved lines without waiting for a fetch.
    loadAll(ids) {
        return Promise.all(ids.map(id => this.update(id, null)));
    }

    // The option went off: the history held in memory is dropped.
    clear() {
        this._trends.clear();
    }

    destroy() {
        this._destroyed = true;
        this._trends.clear();
        this._chains.clear();
    }

    _live() {
        return !this._destroyed && this._isOn();
    }

    async _step(id, snapshot) {
        if (!this._live())
            return;
        let trend = this._trends.get(id) ?? await this._read(id, snapshot);
        if (!this._live())
            return;
        if (snapshot) {
            trend = recordTrend(trend, this._rowsOf(id, snapshot), this._now());
            await this._save(id, trend);
            if (!this._live())
                return;
        }
        this._trends.set(id, trend);
        this._onChange(id);
    }

    // An unreadable file is an empty history, which the next sample overwrites.
    async _read(id, snapshot) {
        try {
            return pruneTrend(await this._load(id, snapshot), this._now());
        } catch (e) {
            console.warn(`ai-usagebar: usage trend read failed: ${e}`);
            return emptyTrend();
        }
    }
}
