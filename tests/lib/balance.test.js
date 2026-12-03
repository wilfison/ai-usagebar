import system from 'system';

import {denominator, consumedPct, withTank} from '../../lib/balance.js';
import {describe, it, assertEqual, summary} from '../_assert.js';

describe('denominator', () => {
    it('the API limit wins over the user tank', () => {
        assertEqual(denominator(50, 200), 50);
    });
    it('falls back to the user tank', () => {
        assertEqual(denominator(null, 200), 200);
        assertEqual(denominator(0, 200), 200);
    });
    it('zero, negative, NaN and Infinity mean no tank', () => {
        for (const v of [0, -5, NaN, Infinity, null, undefined])
            assertEqual(denominator(null, v), null);
    });
});

describe('consumedPct', () => {
    it('is the consumed share, rounded', () => {
        assertEqual(consumedPct(50, 200), 75);
        assertEqual(consumedPct(66.6, 100), 33);
    });
    it('a balance above the tank is 0%', () => {
        assertEqual(consumedPct(300, 200), 0);
    });
    it('a negative balance is 100%', () => {
        assertEqual(consumedPct(-3, 200), 100);
    });
    it('no limit gives null', () => {
        assertEqual(consumedPct(10, 0), null);
    });
});

describe('withTank', () => {
    it('adds the tank when a limit applies', () => {
        const s = withTank({balance: 60}, 100);
        assertEqual(s.tank.limit, 100);
        assertEqual(s.tank.pct, 40);
    });
    it('drops a stale tank when the limit is cleared', () => {
        const s = withTank({balance: 60, tank: {limit: 100, pct: 40}}, 0);
        assertEqual(s.tank, undefined);
        assertEqual(s.balance, 60);
    });
});

system.exit(summary());
