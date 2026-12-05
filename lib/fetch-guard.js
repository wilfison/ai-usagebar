// One vendor's fetch slot: at most one run in flight, and a request made
// meanwhile coalesced into a single `pending` rerun.
export class FetchGuard {
    constructor() {
        this._busy = false;
        this.pending = false;
    }

    get busy() {
        return this._busy;
    }

    // Whether a new run may start; when one is in flight it may not, and the
    // request is remembered as `pending`, to run with the settings current at `end`.
    begin() {
        if (this._busy) {
            this.pending = true;
            return false;
        }
        this._busy = true;
        return true;
    }

    // Settle the run in flight; true when a coalesced request should run now.
    // Without one it does nothing.
    end() {
        if (!this._busy)
            return false;
        this._busy = false;
        const again = this.pending;
        this.pending = false;
        return again;
    }
}
