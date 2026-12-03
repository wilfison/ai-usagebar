import system from 'system';

import {withTank} from '../../../../lib/balance.js';
import {
    parseBalance, parseCacheJson, snapshotToCacheJson, targetKey, regionOf, fakeSnapshot,
    moonshotSeverity, moonshotPeakUsage, placeholders, notifyRows, SchemaError,
} from '../../../../lib/vendors/moonshot/parser.js';
import {Severity} from '../../../../lib/severity.js';
import {describe, it, assertEqual, assertThrows, summary} from '../../../_assert.js';

// Payloads from upstream src/moonshot/types.rs.
const DOCUMENTED = `{"code":0,"data":{"available_balance":49.58894,"voucher_balance":46.58893,
    "cash_balance":3.00001},"scode":"0x0","status":true}`;
const snap = (available, currency = 'USD') => ({available, voucher: 0, cash: available, currency});

describe('parseBalance', () => {
    it('reads the documented envelope', () => {
        const s = parseBalance(DOCUMENTED, 'USD');
        assertEqual(s.available, 49.58894);
        assertEqual(s.voucher, 46.58893);
        assertEqual(s.cash, 3.00001);
        assertEqual(s.currency, 'USD');
    });
    it('a missing message field is fine', () => {
        assertEqual(parseBalance('{"code":0,"data":{"available_balance":1.0,"voucher_balance":0.0,"cash_balance":1.0},"status":true}', 'USD').available, 1);
    });
    it('an in-band failure is rejected, never a zero balance', () => {
        assertThrows(() => parseBalance('{"code":40100,"data":{"available_balance":0.0,"voucher_balance":0.0,"cash_balance":0.0},"status":false}', 'USD'));
        assertThrows(() => parseBalance('{"code":500,"data":{"available_balance":0.0,"voucher_balance":0.0,"cash_balance":0.0},"status":true}', 'USD'));
    });
    it('missing fields are a schema error, not zero', () => {
        assertThrows(() => parseBalance('{}', 'USD'));
        assertThrows(() => parseBalance('{"code":0,"data":{"available_balance":1.0},"status":true}', 'USD'));
    });
    it('a non-numeric balance is rejected', () => {
        let err = null;
        try {
            parseBalance('{"code":0,"data":{"available_balance":"1","voucher_balance":0,"cash_balance":0},"status":true}', 'USD');
        } catch (e) {
            err = e;
        }
        assertEqual(err instanceof SchemaError, true);
    });
    it('a cash debt keeps its sign', () => {
        assertEqual(parseBalance('{"code":0,"data":{"available_balance":1,"voucher_balance":6,"cash_balance":-5},"status":true}', 'CNY').cash, -5);
    });
});

describe('regions', () => {
    it('global is .ai in USD, cn is .cn in CNY, anything else global', () => {
        assertEqual(regionOf('global').base, 'https://api.moonshot.ai');
        assertEqual(regionOf('global').currency, 'USD');
        assertEqual(regionOf('cn').base, 'https://api.moonshot.cn');
        assertEqual(regionOf('cn').currency, 'CNY');
        assertEqual(regionOf('xx').currency, 'USD');
    });
});

describe('cache', () => {
    const T = targetKey('https://api.moonshot.ai/v1/users/me/balance', 'USD', 'k');
    it('round-trips for the same target and never stores a tank', () => {
        const text = snapshotToCacheJson({...snap(7), tank: {limit: 10, pct: 30}}, T);
        assertEqual(text.includes('tank'), false);
        assertEqual(parseCacheJson(text, T).available, 7);
    });
    it('a cache of the other region is discarded', () => {
        const other = targetKey('https://api.moonshot.cn/v1/users/me/balance', 'CNY', 'k');
        assertThrows(() => parseCacheJson(snapshotToCacheJson(snap(7, 'CNY'), other), T));
    });
});

describe('severity', () => {
    it('no credit left is critical', () => {
        assertEqual(moonshotSeverity(snap(0)), Severity.CRITICAL);
        assertEqual(moonshotSeverity(withTank({...snap(0), balance: 0}, 100)), Severity.CRITICAL);
    });
    it('follows the money scale, CNY scaled', () => {
        assertEqual(moonshotSeverity(snap(30)), Severity.LOW);
        assertEqual(moonshotSeverity(snap(30, 'CNY')), Severity.HIGH);
    });
    it('a tank switches to the consumed share', () => {
        const s = withTank({...snap(30), balance: 30}, 200);
        assertEqual(s.tank.pct, 85);
        assertEqual(moonshotSeverity(s), Severity.HIGH);
        assertEqual(moonshotPeakUsage(s).percent, 85);
    });
});

describe('placeholders', () => {
    it('without a tank', () => {
        const m = placeholders({available: 49.5, voucher: 46.5, cash: 3, currency: 'CNY'}, new Date());
        assertEqual(m.get('mns_balance'), '¥49.50');
        assertEqual(m.get('mns_voucher'), '¥46.50');
        assertEqual(m.get('mns_cash'), '¥3.00');
        assertEqual(m.get('mns_pct'), '');
        assertEqual(m.get('session_pct'), '0');
        assertEqual(m.get('session_reset'), '-');
        assertEqual(m.get('weekly_elapsed'), '0');
        assertEqual(m.get('currency'), 'CNY');
        assertEqual(m.get('plan'), 'Moonshot');
    });
    it('with a tank', () => {
        const m = placeholders(withTank({...fakeSnapshot(40), balance: 60}, 100), new Date());
        assertEqual(m.get('mns_pct'), '40');
        assertEqual(m.get('session_pct'), '40');
    });
    it('a balance raises no notification', () => assertEqual(notifyRows(snap(1)).length, 0));
});

system.exit(summary());
