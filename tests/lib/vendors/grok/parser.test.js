import system from 'system';

import {withTank} from '../../../../lib/balance.js';
import {
    parseBalance, codec, targetKey, fakeSnapshot,
    severity, peakUsage, placeholders, notifyRows, SchemaError,
} from '../../../../lib/vendors/grok/parser.js';
import {isTeamId, resolveTeam} from '../../../../lib/vendors/grok/team.js';
import {Severity} from '../../../../lib/severity.js';
import {describe, it, assertEqual, assertDeepEqual, assertThrows, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const snap = balance => ({balance, currency: 'USD'});
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const thrown = fn => {
    try {
        fn();
    } catch (e) {
        return e;
    }
    return null;
};

// Payloads from upstream src/grok/types.rs.
describe('parseBalance (grok)', () => {
    it('a negative total is the money left, in dollars', () =>
        assertDeepEqual(parseBalance('{"changes":[],"total":{"val":"-1000"}}'), snap(10)));
    it('a positive total is a debt', () => assertEqual(parseBalance('{"total":{"val":"250"}}').balance, -2.5));
    it('an empty ledger is zero, not minus zero', () =>
        assertEqual(Object.is(parseBalance('{"total":{"val":"0"}}').balance, 0), true));
    it('a missing or malformed total is a schema error, never $0.00', () => {
        for (const body of ['{}', '{"total":{}}', '{"total":null}', '{"total":{"val":""}}', '{"total":{"val":"n/a"}}', '{"total":{"val":-5}}', '[]'])
            assertEqual(thrown(() => parseBalance(body)) instanceof SchemaError, true, body);
    });
});

describe('resolveTeam', () => {
    const team = o => resolveTeam(JSON.stringify(o));
    it('a team-scoped key names its team in scopeId', () => {
        assertEqual(team({scope: 'SCOPE_TEAM', scopeId: uuid(1)}), uuid(1));
        assertEqual(team({scope: ' scope_team ', scopeId: uuid(1), teamId: uuid(2)}), uuid(1));
    });
    it('the scopeId of an organization is never read as a team', () => {
        const e = thrown(() => team({scope: 'SCOPE_ORGANIZATION', scopeId: 'org-123'}));
        assertEqual(e instanceof SchemaError, true);
        assertEqual(e.message.includes('org-123'), false);
        assertEqual(e.message.includes('Team ID'), true);
    });
    it('an organization key that gives a teamId uses it', () =>
        assertEqual(team({scope: 'SCOPE_ORGANIZATION', scopeId: 'org-123', teamId: uuid(3)}), uuid(3)));
    it('a legacy answer has no scope', () => {
        assertEqual(team({scopeId: null, teamId: uuid(4)}), uuid(4));
        assertEqual(team({scopeId: uuid(5)}), uuid(5));
    });
    it('only a UUID is a team id', () => {
        assertEqual([uuid(1), 'ABCDEF01-2345-6789-abcd-ef0123456789'].every(isTeamId), true);
        assertEqual(['', '..', 'team-1', `${uuid(1)}/x`, ` ${uuid(1)}`].some(isTeamId), false);
        assertThrows(() => team({scopeId: 'team-1'}));
    });
    it('no team, or an unknown scope, is an error', () => {
        assertThrows(() => team({}));
        assertThrows(() => team({scope: 'SCOPE_GALAXY', scopeId: 'x-1'}));
    });
});

describe('cache (grok)', () => {
    const T = targetKey('https://x', null, 'k');
    it('round-trips for the same target and drops a tank', () =>
        assertDeepEqual(codec.decode(codec.encode({...snap(7), tank: {limit: 10, pct: 30}}, T), T), snap(7)));
    it('another team or key is another target', () => {
        assertThrows(() => codec.decode(codec.encode(snap(7), targetKey('https://x', 'team-1', 'k')), T));
        assertThrows(() => codec.decode(codec.encode(snap(7), targetKey('https://x', null, 'other')), T));
    });
    it('a balance that is not a number throws', () =>
        assertThrows(() => codec.decode(codec.encode({balance: '7', currency: 'USD'}, T), T)));
});

describe('severity (grok)', () => {
    it('follows the dollar scale', () => {
        assertEqual(severity(snap(0.5)), Severity.CRITICAL);
        assertEqual(severity(snap(-3)), Severity.CRITICAL);
        assertEqual(severity(snap(25)), Severity.LOW);
        assertEqual(peakUsage(snap(25)).percent, null);
    });
    it('a tank switches to the consumed share', () => {
        const s = withTank(snap(30), 200);
        assertEqual(severity(s), Severity.HIGH);
        assertEqual(peakUsage(s).percent, 85);
    });
});

describe('placeholders (grok)', () => {
    it('without a tank', () => {
        const m = placeholders(snap(25), renderCtx());
        assertEqual(m.get('grok_balance'), '$25.00');
        assertEqual(m.get('grok_pct'), '');
        assertEqual(m.get('session_pct'), '0');
        assertEqual(m.get('session_reset'), '-');
        assertEqual(m.get('currency'), 'USD');
        assertEqual(m.get('plan'), 'Grok');
    });
    it('with a tank', () => {
        const m = placeholders(withTank(fakeSnapshot(40), 100), renderCtx());
        assertEqual(m.get('grok_pct'), '40');
        assertEqual(m.get('session_pct'), '40');
    });
    it('a balance raises no notification', () => assertEqual(notifyRows(snap(1), renderCtx()).length, 0));
});

system.exit(summary());
