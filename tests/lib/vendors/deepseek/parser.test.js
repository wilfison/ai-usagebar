import system from 'system';

import {withTank} from '../../../../lib/balance.js';

import {
    parseBalance, severity, peakUsage, placeholders, SchemaError,
    codec, CACHE_VERSION, fakeSnapshot, notifyRows,
} from '../../../../lib/vendors/deepseek/parser.js';
import {Severity} from '../../../../lib/severity.js';
import {describe, it, assertEqual, assertThrows, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

describe('parseBalance', () => {
    it('prefers the USD info', () => {
        const s = parseBalance(JSON.stringify({
            is_available: true,
            balance_infos: [
                {currency: 'CNY', total_balance: '10.00', granted_balance: '10.00', topped_up_balance: '0.00'},
                {currency: 'USD', total_balance: '1.50', granted_balance: '1.50', topped_up_balance: '0.00'},
            ],
        }));
        assertEqual(s.isAvailable, true);
        assertEqual(s.currency, 'USD');
        assertEqual(s.balance, 1.5);
    });

    it('falls back to CNY when no USD', () => {
        const s = parseBalance(JSON.stringify({
            is_available: true,
            balance_infos: [{currency: 'CNY', total_balance: '20.00', granted_balance: '20.00', topped_up_balance: '0.00'}],
        }));
        assertEqual(s.currency, 'CNY');
        assertEqual(s.balance, 20);
    });

    const BOTH = JSON.stringify({
        is_available: true,
        balance_infos: [
            {currency: 'USD', total_balance: '2.00', granted_balance: '0.00', topped_up_balance: '2.00'},
            {currency: 'CNY', total_balance: '10.00', granted_balance: '0.00', topped_up_balance: '10.00'},
        ],
    });
    const ONLY_CNY = JSON.stringify({
        is_available: true,
        balance_infos: [{currency: 'CNY', total_balance: '20.00', granted_balance: '20.00', topped_up_balance: '0.00'}],
    });

    it('a chosen currency reads that balance', () => {
        const cny = parseBalance(BOTH, 'cny');
        assertEqual(cny.currency, 'CNY');
        assertEqual(cny.balance, 10);
        assertEqual(cny.selectedCurrency, 'CNY');
        assertEqual(parseBalance(BOTH, 'usd').balance, 2);
    });

    it('auto records no choice', () => {
        assertEqual(parseBalance(BOTH).selectedCurrency, null);
        assertEqual(parseBalance(BOTH, 'auto').currency, 'USD');
    });

    it('a chosen currency the account lacks is an error, not the other one', () => {
        let message = '';
        try {
            parseBalance(ONLY_CNY, 'usd');
        } catch (e) {
            message = e instanceof SchemaError ? e.message : '';
        }
        assertEqual(message.includes('no USD balance'), true);
        assertEqual(parseBalance(ONLY_CNY, 'cny').balance, 20);
    });

    it('two balances in one currency are schema drift, not the first one', () => {
        const usd = {currency: 'USD', total_balance: '2.00', granted_balance: '0.00', topped_up_balance: '2.00'};
        const twice = JSON.stringify({is_available: true, balance_infos: [usd, usd]});
        assertThrows(() => parseBalance(twice));
        assertThrows(() => parseBalance(twice, 'usd'));
    });

    it('empty balance_infos → schema drift (no currency to scale by)', () =>
        assertThrows(() => parseBalance('{"is_available":false,"balance_infos":[]}')));

    it('a currency other than USD/CNY → SchemaError, never read on the USD scale', () => {
        let threw = false;
        try {
            parseBalance(JSON.stringify({
                is_available: true,
                balance_infos: [{currency: 'EUR', total_balance: '3.00', granted_balance: '3.00', topped_up_balance: '0.00'}],
            }));
        } catch (e) {
            threw = e instanceof SchemaError;
        }
        assertEqual(threw, true);
    });
});

describe('severity', () => {
    it('unavailable → critical', () =>
        assertEqual(severity({isAvailable: false, balance: 999, currency: 'USD'}), Severity.CRITICAL));

    it('USD thresholds (1/5/20)', () => {
        assertEqual(severity({isAvailable: true, balance: 0.5, currency: 'USD'}), Severity.CRITICAL);
        assertEqual(severity({isAvailable: true, balance: 3, currency: 'USD'}), Severity.HIGH);
        assertEqual(severity({isAvailable: true, balance: 10, currency: 'USD'}), Severity.MID);
        assertEqual(severity({isAvailable: true, balance: 50, currency: 'USD'}), Severity.LOW);
    });

    it('CNY thresholds (7/35/140)', () => {
        assertEqual(severity({isAvailable: true, balance: 5, currency: 'CNY'}), Severity.CRITICAL);
        assertEqual(severity({isAvailable: true, balance: 20, currency: 'CNY'}), Severity.HIGH);
        assertEqual(severity({isAvailable: true, balance: 100, currency: 'CNY'}), Severity.MID);
        assertEqual(severity({isAvailable: true, balance: 200, currency: 'CNY'}), Severity.LOW);
    });
});

describe('peakUsage', () => {
    it('has no percentage or reset window (notifies via severity)', () => {
        const p = peakUsage({isAvailable: true, balance: 0.5, currency: 'USD'});
        assertEqual(p.percent, null);
        assertEqual(p.resetsAt, null);
    });
});

describe('corrupt payloads throw instead of coining a zero balance', () => {
    it('parseBalance rejects unparseable, non-object and non-numeric bodies', () => {
        assertThrows(() => parseBalance('not json'));
        assertThrows(() => parseBalance('[]'));
        assertThrows(() => parseBalance(JSON.stringify({is_available: true,
            balance_infos: [{currency: 'USD', total_balance: 'lots', granted_balance: '0', topped_up_balance: '0'}]})));
    });

    it('codec.decode rejects a corrupt cache', () => {
        const v = snapshot => JSON.stringify({cacheVersion: CACHE_VERSION, snapshot});
        assertThrows(() => codec.decode('{'));
        assertThrows(() => codec.decode('null'));
        assertThrows(() => codec.decode(v({isAvailable: true, balance: '5', granted: 0, toppedUp: 0, currency: 'USD'})));
        assertThrows(() => codec.decode(v({isAvailable: true, balance: 5, granted: 0, toppedUp: 0, currency: ''})));
        assertThrows(() => codec.decode(v({isAvailable: true, balance: 5, granted: 0, toppedUp: 0, currency: 'CNY', selectedCurrency: 'USD'})));
    });

    it('the cache is versioned; an unversioned one from an older release is refused', () => {
        const snap = {isAvailable: true, balance: 5, granted: 5, toppedUp: 0, currency: 'USD'};
        assertEqual(JSON.parse(codec.encode(snap)).cacheVersion, CACHE_VERSION);
        assertThrows(() => codec.decode('{"is_available":true,"balance":3,"granted":3,"topped_up":0,"currency":"USD"}'));
    });
});

describe('cache JSON round-trip', () => {
    it('codec.encode → codec.decode is identity', () => {
        const snap = {isAvailable: true, balance: 5.5, granted: 5, toppedUp: 0.5, currency: 'USD'};
        const round = codec.decode(codec.encode(snap));
        assertEqual(round.isAvailable, true);
        assertEqual(round.balance, 5.5);
        assertEqual(round.toppedUp, 0.5);
        assertEqual(round.currency, 'USD');
    });
});

describe('placeholders', () => {
    it('emits ds_* family + cross-vendor aliases', () => {
        const m = placeholders({isAvailable: true, balance: 5, granted: 5, toppedUp: 0, currency: 'USD'}, renderCtx({now: new Date()}));
        assertEqual(m.get('ds_balance'), '$5.00');
        assertEqual(placeholders({isAvailable: true, balance: -5.71, granted: 0, toppedUp: 0, currency: 'CNY'}, renderCtx({now: new Date()}))
            .get('ds_balance'), '-CN¥5.71');
        assertEqual(m.get('ds_available'), 'up');
        assertEqual(m.get('currency'), 'USD');
        assertEqual(m.get('plan'), 'DeepSeek');
        assertEqual(m.get('session_pct'), '0');
        assertEqual(m.get('session_reset'), '-');
    });
});

describe('fakeSnapshot', () => {
    it('reads pct as the consumed share of a nominal $100 balance', () => {
        const s = fakeSnapshot(23);
        assertEqual(s.isAvailable, true);
        assertEqual(s.balance, 77);
        assertEqual(s.currency, 'USD');
        assertEqual(severity(s), Severity.LOW);
    });

    it('leaves a critical balance at high pct', () => {
        assertEqual(severity(fakeSnapshot(100)), Severity.CRITICAL);
    });
});

describe('fakeSnapshot: per-kind percentages', () => {
    it('the balance follows credits', () => assertEqual(fakeSnapshot({base: 10, credits: 60}).balance, 40));
});

describe('placeholders: elapsed aliases', () => {
    it('no window → 0', () => {
        const m = placeholders({isAvailable: true, balance: 5, granted: 5, toppedUp: 0, currency: 'USD'}, renderCtx({now: new Date()}));
        assertEqual(m.get('session_elapsed'), '0');
        assertEqual(m.get('weekly_elapsed'), '0');
    });
});

describe('notifyRows', () => {
    it('a balance has nothing to notify', () => {
        const snap = {isAvailable: true, balance: 0.5, granted: 0, toppedUp: 0.5, currency: 'USD'};
        assertEqual(notifyRows(snap, renderCtx()).length, 0);
    });
});

describe('balance tank', () => {
    const snap = {isAvailable: true, balance: 50, granted: 50, toppedUp: 0, currency: 'USD'};
    it('fakeSnapshot(40) with a $100 tank is 40% consumed', () => {
        const s = withTank(fakeSnapshot(40), 100);
        assertEqual(s.tank.pct, 40);
        assertEqual(placeholders(s, renderCtx({now: new Date()})).get('ds_pct'), '40');
    });
    it('without a tank the same snapshot has no percentage', () => {
        const s = withTank(fakeSnapshot(40), null);
        assertEqual(s.tank, undefined);
        assertEqual(placeholders(s, renderCtx({now: new Date()})).get('ds_pct'), '');
        assertEqual(placeholders(s, renderCtx({now: new Date()})).get('session_pct'), '0');
        assertEqual(peakUsage(s).percent, null);
    });
    it('session_pct and ds_pct carry the consumed share', () => {
        const m = placeholders(withTank(snap, 200), renderCtx({now: new Date()}));
        assertEqual(m.get('session_pct'), '75');
        assertEqual(m.get('ds_pct'), '75');
    });
    it('severity follows the consumed share with a tank', () => {
        // $50 left is LOW on the money scale but 75% of a $200 tank is HIGH.
        assertEqual(severity(snap), Severity.LOW);
        assertEqual(severity(withTank(snap, 200)), Severity.HIGH);
    });
    it('an unavailable API stays critical with a tank', () => {
        assertEqual(severity(withTank({...snap, isAvailable: false}, 200)), Severity.CRITICAL);
    });
});

system.exit(summary());
