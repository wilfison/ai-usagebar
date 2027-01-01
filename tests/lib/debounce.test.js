import system from 'system';

import {Debounce} from '../../lib/debounce.js';
import {describe, it, assertEqual, summary} from '../_assert.js';
import {fakeTimers} from '../_harness.js';

function setup() {
    const timers = fakeTimers();
    const out = {timers, runs: 0};
    out.debounce = new Debounce({timers, arm: fn => timers.millis(400, fn), run: () => out.runs++});
    return out;
}

describe('Debounce', () => {
    it('a burst runs once, after the last call', () => {
        const s = setup();
        s.debounce.queue();
        const [first] = s.timers.live.keys();
        s.debounce.queue();
        assertEqual(s.timers.live.size, 1);
        assertEqual(s.timers.live.has(first), false, 'the wait starts again');
        assertEqual(s.runs, 0);
        s.timers.fire('millis');
        assertEqual(s.runs, 1);
        assertEqual(s.timers.live.size, 0);
    });
    it('may be queued again after it ran', () => {
        const s = setup();
        for (let i = 0; i < 2; i++) {
            s.debounce.queue();
            s.timers.fire('millis');
        }
        assertEqual(s.runs, 2);
    });
    it('cancel drops the wait, and is fine with none', () => {
        const s = setup();
        s.debounce.cancel();
        s.debounce.queue();
        s.debounce.cancel();
        assertEqual(s.timers.live.size, 0);
        assertEqual(s.runs, 0);
    });
});

system.exit(summary());
