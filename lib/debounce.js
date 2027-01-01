// One call for a burst, once it has been quiet for a while. Pure: the timers
// are injected.
export class Debounce {
    // `arm(fn)` starts the wait on `timers` and answers its id.
    constructor({timers, arm, run}) {
        this._timers = timers;
        this._arm = arm;
        this._run = run;
        this._timerId = null;
    }

    // Each call starts the wait again.
    queue() {
        this.cancel();
        this._timerId = this._arm(() => {
            this._timerId = null;
            this._run();
            return false;
        });
    }

    cancel() {
        if (this._timerId !== null)
            this._timers.remove(this._timerId);
        this._timerId = null;
    }
}
