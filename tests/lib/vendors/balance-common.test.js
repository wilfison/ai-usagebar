import system from 'system';

import {balanceSeverity, finiteField, sharedBalancePlaceholders, balanceSection} from '../../../lib/vendors/balance-common.js';
import {SchemaError} from '../../../lib/vendors/parse-common.js';
import {Severity} from '../../../lib/severity.js';
import {defaultTheme} from '../../../lib/theme.js';
import {describe, it, assertEqual, assertDeepEqual, assertThrows, summary} from '../../_assert.js';

const theme = defaultTheme();
const META = {cacheAgeMs: 0, stale: false, lastError: null};

describe('balanceSeverity', () => {
    const at = (balance, currency = 'USD') => balanceSeverity({balance, currency});

    it('the USD scale', () => {
        assertEqual(at(0.5), Severity.CRITICAL);
        assertEqual(at(3), Severity.HIGH);
        assertEqual(at(10), Severity.MID);
        assertEqual(at(20), Severity.LOW);
    });
    it('CNY is scaled', () => {
        assertEqual(at(6, 'CNY'), Severity.CRITICAL);
        assertEqual(at(30, 'CNY'), Severity.HIGH);
        assertEqual(at(100, 'CNY'), Severity.MID);
        assertEqual(at(140, 'CNY'), Severity.LOW);
    });
});

describe('finiteField', () => {
    const n = finiteField('zz');

    it('passes a finite number through', () => assertEqual(n(-1.5, 'cash'), -1.5));
    it('anything else throws, naming the vendor and the field', () => {
        for (const bad of ['1', null, undefined, NaN, Infinity])
            assertThrows(() => n(bad, 'cash'));
        try {
            n('1', 'cash');
        } catch (e) {
            assertEqual(e instanceof SchemaError, true);
            assertEqual(e.message, 'zz cache: cash is not a number');
        }
    });
});

describe('sharedBalancePlaceholders', () => {
    it('reads like a vendor with no window', () => {
        const m = new Map();
        sharedBalancePlaceholders(m, {plan: 'ZZ'});
        assertDeepEqual([...m], [
            ['session_pct', '0'], ['session_reset', '-'], ['weekly_pct', '0'], ['weekly_reset', '-'],
            ['session_elapsed', '0'], ['weekly_elapsed', '0'], ['session_pace', ''], ['weekly_pace', ''], ['plan', 'ZZ'],
        ]);
    });
    it('carries a consumed share where the vendor has one', () => {
        const m = new Map();
        sharedBalancePlaceholders(m, {sessionPct: '40', weeklyPct: '40', plan: 'ZZ'});
        assertEqual(m.get('session_pct'), '40');
        assertEqual(m.get('weekly_pct'), '40');
    });
});

describe('balanceSection', () => {
    const section = (snapshot, more = {}) =>
        balanceSection({title: 'ZZ', snapshot, severity: Severity.LOW, subLine: 'sub', ...more}, META, {theme, _: s => s.toUpperCase()});

    it('a balance gauge with no bar, titled by the vendor', () => {
        const s = section({balance: 12.5, currency: 'USD'});
        assertEqual(s.title, 'ZZ');
        assertEqual(s.plan, 'ZZ');
        assertEqual(s.rows[0].kind, 'gauge');
        assertEqual(s.rows[0].title, 'BALANCE');
        assertEqual(s.rows[0].pct, null);
        assertEqual(s.rows[0].value, '$12.50');
        assertEqual(s.rows[0].subLine, 'sub');
    });
    it('a tank adds its bar after the gauge', () => {
        const without = section({balance: 50, currency: 'USD'});
        const withTank = section({balance: 50, currency: 'USD', tank: {limit: 200, pct: 75}});
        assertEqual(withTank.rows.length, without.rows.length + 1);
        assertEqual(withTank.rows[1].pct, 75);
    });
    it('the status row is the vendor\'s own, dimmed', () => {
        const s = section({balance: 0, currency: 'USD'}, {status: {icon: 'i', text: 'blocked'}});
        assertDeepEqual(s.rows[1], {kind: 'text', tone: 'dim', icon: 'i', text: 'blocked'});
    });
});

system.exit(summary());
