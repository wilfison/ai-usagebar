import system from 'system';

import {
    parseUsage,
    peakUsage,
    formatMinor,
    codec,
    formatExtraAmount,
    placeholders,
    fakeSnapshot,
    resetsAvailable,
    SchemaError, notifyRows, resetCredits, ULTRA, credsPlanLabel, ExtraStatus, dollarsToCents,
} from '../../../../lib/vendors/anthropic/parser.js';
import {anthropicAdapter} from '../../../../lib/vendors/anthropic/adapter.js';
import {Severity} from '../../../../lib/severity.js';
import {substitute} from '../../../../lib/format.js';
import {describe, it, assertEqual, assertThrows, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const FULL = JSON.stringify({
    five_hour: {utilization: 42.7, resets_at: '2026-05-23T17:30:00Z'},
    seven_day: {utilization: 27.0, resets_at: '2026-05-30T12:00:00Z'},
    seven_day_sonnet: {utilization: 4.2, resets_at: '2026-05-30T12:00:00Z'},
    extra_usage: {is_enabled: true, monthly_limit: 5000, used_credits: 250},
});

function win(pct) {
    return {utilizationPct: pct, resetsAt: null};
}

function snap(session, weekly, sonnetPct, extra, scopedPcts = []) {
    return {
        plan: 'Max 5x',
        session: win(session),
        weekly: win(weekly),
        sonnet: sonnetPct === null ? null : win(sonnetPct),
        scoped: scopedPcts.map((pct) => ({label: 'Fable', utilizationPct: pct, resetsAt: null})),
        extra: extra === null ? null : {limitCents: extra[0], spentCents: extra[1]},
    };
}

describe('parseUsage', () => {
    it('parses a full response (float util rounds, sonnet + extra present)', () => {
        const s = parseUsage(FULL, 'Max 5x');
        assertEqual(s.plan, 'Max 5x');
        assertEqual(s.session.utilizationPct, 43); // 42.7 rounded to nearest
        assertEqual(s.weekly.utilizationPct, 27);
        assertEqual(s.sonnet.utilizationPct, 4);
        assertEqual(s.extra.limitCents, 5000);
        assertEqual(s.extra.spentCents, 250);
        assertEqual(s.session.resetsAt instanceof Date, true);
    });

    it('accepts a Uint8Array body', () => {
        const s = parseUsage(new TextEncoder().encode(FULL), 'Pro');
        assertEqual(s.plan, 'Pro');
        assertEqual(s.session.utilizationPct, 43);
    });

    it('missing sonnet + extra → both null', () => {
        const s = parseUsage(JSON.stringify({
            five_hour: {utilization: 0, resets_at: '2026-05-23T17:30:00Z'},
            seven_day: {utilization: 0, resets_at: '2026-05-30T12:00:00Z'},
        }), 'Pro');
        assertEqual(s.sonnet, null);
        assertEqual(s.extra, null);
    });

    it('disabled extra_usage → extra null', () => {
        const s = parseUsage(JSON.stringify({
            five_hour: {utilization: 0},
            seven_day: {utilization: 0},
            extra_usage: {is_enabled: false, monthly_limit: 5000, used_credits: 0},
        }), 'Pro');
        assertEqual(s.extra, null);
    });

    it('empty {} → neutral snapshot (no throw)', () => {
        const s = parseUsage('{}', 'Unknown');
        assertEqual(s.session.utilizationPct, 0);
        assertEqual(s.weekly.utilizationPct, 0);
        assertEqual(s.session.resetsAt, null);
        assertEqual(s.sonnet, null);
        assertEqual(s.extra, null);
    });

    it('unparseable resets_at → null, utilization still parsed', () => {
        const s = parseUsage(JSON.stringify({
            five_hour: {utilization: 50, resets_at: 'not a date'},
            seven_day: {utilization: 0},
        }), 'Pro');
        assertEqual(s.session.resetsAt, null);
        assertEqual(s.session.utilizationPct, 50);
    });

    it('sanitizes the scoped model label', () => {
        const s = parseUsage(JSON.stringify({limits: [{kind: 'weekly_scoped', percent: 1,
            scope: {model: {display_name: 'Fa‮ble\u0007'}}}]}), 'Pro');
        assertEqual(s.scoped[0].label, 'Fable');
    });

    const extraOf = (eu) => parseUsage(JSON.stringify({extra_usage: Object.assign({is_enabled: true}, eu)}), 'Pro').extra;

    it('monthly_limit null keeps the block with no cap', () => {
        const e = extraOf({monthly_limit: null, used_credits: 14157.0});
        assertEqual(e.limitCents, null);
        assertEqual(e.spentCents, 14157);
    });

    it('drops an enabled block without used_credits', () => {
        assertEqual(extraOf({monthly_limit: 5000}), null);
        assertEqual(extraOf({monthly_limit: 5000, used_credits: null}), null);
    });

    it('is_enabled:false drops the block even with a spend', () =>
        assertEqual(extraOf({is_enabled: false, used_credits: 250}), null));

    it('negative money values are schema drift', () => {
        assertThrows(() => extraOf({monthly_limit: -1, used_credits: 0}));
        assertThrows(() => extraOf({used_credits: -250}));
    });

    it('reads currency and decimal_places, accepting an integral float scale', () => {
        const e = extraOf({used_credits: 14157, currency: 'BRL', decimal_places: 2.0});
        assertEqual(e.currency, 'BRL');
        assertEqual(e.decimalPlaces, 2);
    });

    it('rejects an invalid currency or decimal_places', () => {
        for (const currency of ['brl', 'BR', 'R$', 'BRLX', 7])
            assertThrows(() => extraOf({used_credits: 1, currency}));
        for (const dp of [-1, 7, 2.5, '2'])
            assertThrows(() => extraOf({used_credits: 1, decimal_places: dp}));
    });

    it('extra money values accept floats and truncate', () => {
        const s = parseUsage(JSON.stringify({
            extra_usage: {is_enabled: true, monthly_limit: 5000.9, used_credits: 250.9},
        }), 'Max 5x');
        assertEqual(s.extra.limitCents, 5000);
        assertEqual(s.extra.spentCents, 250);
    });

    it('invalid JSON throws SchemaError', () => {
        assertThrows(() => parseUsage('{not json', 'Pro'));
        let threw = false;
        try {
            parseUsage('{not json', 'Pro');
        } catch (e) {
            threw = e instanceof SchemaError;
        }
        assertEqual(threw, true, 'should be a SchemaError');
    });

    it('non-object top-level (array / scalar) throws', () => {
        assertThrows(() => parseUsage('[]', 'Pro'));
        assertThrows(() => parseUsage('42', 'Pro'));
        assertThrows(() => parseUsage('null', 'Pro'));
    });

    it('lifts weekly_scoped limits into scoped; unscoped entries never duplicate', () => {
        const s = parseUsage(JSON.stringify({
            five_hour: {utilization: 10, resets_at: '2026-07-08T22:59:59Z'},
            seven_day: {utilization: 55, resets_at: '2026-07-10T10:59:59Z'},
            limits: [
                {kind: 'session', percent: 10, resets_at: '2026-07-08T22:59:59Z', scope: null},
                {kind: 'weekly_all', percent: 55, resets_at: '2026-07-10T10:59:59Z', scope: null},
                {
                    kind: 'weekly_scoped', percent: 84, resets_at: '2026-07-10T10:59:59Z',
                    scope: {model: {id: null, display_name: 'Fable'}, surface: null},
                },
            ],
        }), 'Pro');
        assertEqual(s.scoped.length, 1);
        assertEqual(s.scoped[0].label, 'Fable');
        assertEqual(s.scoped[0].utilizationPct, 84);
        assertEqual(s.scoped[0].resetsAt instanceof Date, true);
        assertEqual(s.weekly.utilizationPct, 55); // unscoped weekly stays put
    });

    it('missing limits[] → scoped empty (no throw)', () => {
        const s = parseUsage(JSON.stringify({
            five_hour: {utilization: 0, resets_at: '2026-05-23T17:30:00Z'},
            seven_day: {utilization: 0, resets_at: '2026-05-30T12:00:00Z'},
        }), 'Pro');
        assertEqual(Array.isArray(s.scoped), true);
        assertEqual(s.scoped.length, 0);
    });

    it('weekly_scoped without a model display_name is ignored', () => {
        const s = parseUsage(JSON.stringify({
            five_hour: {utilization: 0},
            seven_day: {utilization: 0},
            limits: [
                {kind: 'weekly_scoped', percent: 90, resets_at: '2026-07-10T10:59:59Z', scope: {model: {id: 'x', display_name: null}}},
                {kind: 'weekly_scoped', percent: 70, resets_at: '2026-07-10T10:59:59Z', scope: {model: {}}},
                {kind: 'weekly_scoped', percent: 60, resets_at: '2026-07-10T10:59:59Z', scope: null},
            ],
        }), 'Pro');
        assertEqual(s.scoped.length, 0);
    });
});

describe('anthropicSeverity', () => {
    it('picks worst of three windows', () => {
        assertEqual(anthropicAdapter.severity(snap(40, 60, 80, null)), Severity.HIGH); // 80
    });

    it('ignores extra when no window at cap', () => {
        assertEqual(anthropicAdapter.severity(snap(50, 60, null, [10000, 9500])), Severity.MID); // 60
    });

    it('promotes extra to critical when a window is at 100', () => {
        assertEqual(anthropicAdapter.severity(snap(100, 50, null, [10000, 9500])), Severity.CRITICAL);
    });

    it('falls through to extra when extra higher than capped window', () => {
        assertEqual(anthropicAdapter.severity(snap(100, 50, null, [10000, 10000])), Severity.CRITICAL);
    });

    it('counts scoped windows in the max (weekly 55 mid + Fable 84 → high)', () => {
        assertEqual(anthropicAdapter.severity(snap(10, 55, null, null, [84])), Severity.HIGH);
    });

    it('a scoped window at 100 is a cap hit that promotes extra into the peak', () => {
        // No unscoped window at cap; only the scoped 100 triggers the cap-hit
        // path, promoting extra (spent 150% of limit) into the peak.
        const s = snap(10, 50, null, [10000, 15000], [100]);
        assertEqual(peakUsage(s).percent, 150);
        assertEqual(anthropicAdapter.severity(s), Severity.CRITICAL);
    });
});

describe('peakUsage', () => {
    it('returns the peak percent and the winning window resets_at', () => {
        const s = parseUsage(FULL, 'Max 5x'); // session 42.7→43 is the max
        const p = peakUsage(s);
        assertEqual(p.percent, 43);
        assertEqual(p.resetsAt, s.session.resetsAt);
    });
    it('selects the weekly window when it is the peak', () => {
        const s = parseUsage(JSON.stringify({
            five_hour: {utilization: 10, resets_at: '2026-05-23T17:30:00Z'},
            seven_day: {utilization: 80, resets_at: '2026-05-30T12:00:00Z'},
        }), 'Pro');
        const p = peakUsage(s);
        assertEqual(p.percent, 80);
        assertEqual(p.resetsAt, s.weekly.resetsAt);
    });
});

describe('formatMinor', () => {
    it('formats legacy cents as $D.CC', () => {
        assertEqual(formatMinor(0, 2), '$0.00');
        assertEqual(formatMinor(50, 2), '$0.50');
        assertEqual(formatMinor(5000, 2), '$50.00');
    });

    it('formats negative amounts with the sign ahead of the symbol', () => {
        assertEqual(formatMinor(-150, 2), '-$1.50');
        assertEqual(formatMinor(-1, 2, 'EUR'), '-€0.01');
    });

    it('uses the symbol table, else trails the code', () => {
        assertEqual(formatMinor(14157, 2, 'BRL'), 'R$141.57');
        assertEqual(formatMinor(350, 2, 'GBP'), '£3.50');
        assertEqual(formatMinor(1200, 0, 'JPY'), '¥1200');
        assertEqual(formatMinor(99, 2, 'CNY'), '¥0.99');
        assertEqual(formatMinor(12345, 3, 'KWD'), '12.345 KWD');
    });
});

describe('formatExtraAmount', () => {
    const fmt = (currency, decimalPlaces, minor) => formatExtraAmount({currency, decimalPlaces}, minor);

    it('both fields → that scale and currency', () => assertEqual(fmt('BRL', 2, 14157), 'R$141.57'));
    it('currency without decimal_places → raw minor units', () => assertEqual(fmt('BRL', null, 14157), '14157 minor units BRL'));
    it('the minor-units wording is translated', () =>
        assertEqual(formatExtraAmount({currency: 'BRL', decimalPlaces: null}, -5, s => `[${s}]`), '[-5 minor units BRL]'));
    it('decimal_places without currency → that scale with $', () => assertEqual(fmt(null, 3, 14157), '$14.157'));
    it('neither → legacy $ cents', () => assertEqual(fmt(null, null, 14157), '$141.57'));
    it('a snapshot built without the fields reads as legacy', () =>
        assertEqual(formatExtraAmount({limitCents: 1, spentCents: 250}, 250), '$2.50'));
});

describe('placeholders', () => {
    // now fixed; session resets in exactly 1h 30m (5400s) of a 5h (18000s)
    // window → elapsed 70%, delta 42-70 = -28 → "28pts under".
    const now = new Date('2026-06-05T00:00:00Z');
    const resetsAt = new Date(now.getTime() + 5400 * 1000);
    const s = {
        plan: 'Max 5x',
        session: {utilizationPct: 42, resetsAt},
        weekly: {utilizationPct: 10, resetsAt: null},
        sonnet: null,
        extra: null,
    };

    it('renders the default bar format', () => {
        const out = substitute('{vendor_short} {session_pct}% · {session_reset}', placeholders(s, renderCtx({now})));
        assertEqual(out, 'cld 42% · 1h 30m');
    });

    it('renders a custom format using a pace key', () => {
        const out = substitute('{session_pct}% ({session_pace_pts})', placeholders(s, renderCtx({now})));
        assertEqual(out, '42% (28pts under)');
    });

    it('sonnet-absent defaults present; *_bar keys omitted', () => {
        const m = placeholders(s, renderCtx({now}));
        assertEqual(m.get('sonnet_pct'), '0');
        assertEqual(m.get('sonnet_reset'), '-');
        assertEqual(m.get('sonnet_elapsed'), '0');
        assertEqual(m.get('extra_spent'), '');
        assertEqual(m.get('extra_pct'), '0');
        assertEqual(m.has('session_bar'), false);
        assertEqual(m.has('sonnet_bar'), false);
        assertEqual(m.has('extra_bar'), false);
        assertEqual(m.get('icon'), '󰚩');
    });

    it('includes extra spent/limit/pct when extra present', () => {
        const withExtra = {...s, extra: {limitCents: 5000, spentCents: 250}};
        const m = placeholders(withExtra, renderCtx({now}));
        assertEqual(m.get('extra_spent'), '$2.50');
        assertEqual(m.get('extra_limit'), '$50.00');
        assertEqual(m.get('extra_pct'), '5'); // 250*100/5000
    });

    it('no cap: extra_limit is - and extra_pct is 0', () => {
        const m = placeholders({...s, extra: {limitCents: null, spentCents: 14157, currency: 'BRL', decimalPlaces: 2}}, renderCtx({now}));
        assertEqual(m.get('extra_spent'), 'R$141.57');
        assertEqual(m.get('extra_limit'), '-');
        assertEqual(m.get('extra_pct'), '0');
    });
});

describe('cache round-trip', () => {
    it('restores windows, scoped limits and the currency-aware extra block', () => {
        const snap = parseUsage(JSON.stringify(Object.assign(JSON.parse(FULL), {
            extra_usage: {is_enabled: true, monthly_limit: null, used_credits: 14157, currency: 'BRL', decimal_places: 2},
            limits: [{kind: 'weekly_scoped', percent: 30, resets_at: '2026-05-30T12:00:00Z', scope: {model: {display_name: 'Fable'}}}],
        })), 'Max 5x');
        const back = codec.decode(codec.encode(snap));
        assertEqual(back.session.resetsAt.getTime(), snap.session.resetsAt.getTime());
        assertEqual(back.scoped[0].label, 'Fable');
        assertEqual(back.scoped[0].resetsAt instanceof Date, true);
        assertEqual(back.extra.limitCents, null);
        assertEqual(back.extra.currency, 'BRL');
        assertThrows(() => codec.decode(FULL));
    });
});

describe('fakeSnapshot', () => {
    it('sets every window to the clamped percentage', () => {
        const s = fakeSnapshot(23);
        assertEqual(s.session.utilizationPct, 23);
        assertEqual(s.weekly.utilizationPct, 23);
        assertEqual(s.sonnet.utilizationPct, 23);
        assertEqual(s.scoped[0].label, 'Fable');
        assertEqual(s.scoped[0].utilizationPct, 23);
        assertEqual(peakUsage(s).percent, 23);
        assertEqual(s.extra, null);
    });
});

describe('fakeSnapshot: per-kind percentages', () => {
    const s = fakeSnapshot({base: 10, session: 10, weekly: 95, sonnet: 30, scoped: 50, credits: 80});
    it('each window takes its own kind', () => {
        assertEqual(s.session.utilizationPct, 10);
        assertEqual(s.weekly.utilizationPct, 95);
        assertEqual(s.sonnet.utilizationPct, 30);
        assertEqual(s.scoped[0].utilizationPct, 50);
        assertEqual(peakUsage(s).percent, 95);
    });
    it('cloud credits follow credits', () => assertEqual(s.cloudCredits.remainingCents, 5000));
});

function withGrants(cedarEmber) {
    return JSON.stringify({
        five_hour: {utilization: 2, resets_at: '2026-09-24T17:49:59Z'},
        seven_day: {utilization: 63, resets_at: '2026-09-25T08:59:59Z'},
        ...(cedarEmber === undefined ? {} : {cedar_ember: cedarEmber}),
    });
}

function grant(overrides = {}) {
    return {
        id: 'a-redemption-handle',
        label: 'Claude Opus 5.5 launch reset',
        resets_total: 2,
        resets_left: 2,
        starts_at: '2026-09-22T16:00:00+00:00',
        ends_at: '2026-10-22T16:00:00+00:00',
        paused: false,
        usable_now: true,
        ...overrides,
    };
}

describe('parseUsage: cedar_ember resets', () => {
    it('counts only usable, unpaused grants with resets left', () => {
        const s = parseUsage(withGrants({
            eligible: true,
            grants: [grant(), grant({label: 'Paused', paused: true}), grant({label: 'Spent', resets_left: 0})],
        }), 'Team');
        assertEqual(s.resets.length, 1);
        assertEqual(s.resets[0].label, 'Claude Opus 5.5 launch reset');
        assertEqual(s.resets[0].resetsLeft, 2);
        assertEqual(s.resets[0].endsAt.getTime(), Date.parse('2026-10-22T16:00:00Z'));
    });

    it('never keeps the redemption id', () => {
        const s = parseUsage(withGrants({eligible: true, grants: [grant()]}), 'Team');
        assertEqual('id' in s.resets[0], false);
        assertEqual(codec.encode(s).includes('a-redemption-handle'), false);
    });

    it('a grant missing usable_now is not counted', () => {
        const g = grant();
        delete g.usable_now;
        assertEqual(parseUsage(withGrants({eligible: true, grants: [g]}), 'Team').resets.length, 0);
    });

    it('no cedar_ember block → []', () => {
        assertEqual(parseUsage(withGrants(undefined), 'Team').resets.length, 0);
    });

    it('eligible absent → []', () => {
        assertEqual(parseUsage(withGrants({grants: [grant()]}), 'Team').resets.length, 0);
    });

    it('eligible false → []', () => {
        const s = parseUsage(withGrants({eligible: false, ineligible_reason: 'surface', grants: [grant()]}), 'Team');
        assertEqual(s.resets.length, 0);
    });

    it('a 90-character label is dropped but the grant still counts', () => {
        const s = parseUsage(withGrants({eligible: true, grants: [grant({label: 'x'.repeat(90)})]}), 'Team');
        assertEqual(s.resets.length, 1);
        assertEqual(s.resets[0].label, null);
    });

    it('a label with a control character is dropped', () => {
        const s = parseUsage(withGrants({eligible: true, grants: [grant({label: 'bad\u001b[31m'})]}), 'Team');
        assertEqual(s.resets[0].label, null);
    });

    it('an 80-character label is kept', () => {
        const s = parseUsage(withGrants({eligible: true, grants: [grant({label: 'y'.repeat(80)})]}), 'Team');
        assertEqual(s.resets[0].label, 'y'.repeat(80));
    });

    it('ends_at absent → endsAt null', () => {
        const g = grant();
        delete g.ends_at;
        assertEqual(parseUsage(withGrants({eligible: true, grants: [g]}), 'Team').resets[0].endsAt, null);
    });

    it('grants survive the cache round-trip', () => {
        const s = parseUsage(withGrants({eligible: true, grants: [grant(), grant({label: 'Second', resets_left: 1})]}), 'Team');
        const back = codec.decode(codec.encode(s));
        assertEqual(back.resets.length, 2);
        assertEqual(back.resets[1].label, 'Second');
        assertEqual(back.resets[1].resetsLeft, 1);
        assertEqual(back.resets[0].endsAt instanceof Date, true);
        assertEqual(back.resets[0].endsAt.getTime(), s.resets[0].endsAt.getTime());
    });

    it('a cache from the previous version is refused', () => {
        let thrown = false;
        try {
            codec.decode(JSON.stringify({cacheVersion: 1, snapshot: {}}));
        } catch (e) {
            thrown = e instanceof SchemaError;
        }
        assertEqual(thrown, true);
    });
});

describe('placeholders: resets', () => {
    const NOW = new Date('2026-09-24T12:00:00Z');

    it('sums resets_left across grants', () => {
        const s = parseUsage(withGrants({eligible: true, grants: [grant(), grant({resets_left: 1})]}), 'Team');
        assertEqual(resetsAvailable(s), 3);
        const m = placeholders(s, renderCtx({now: NOW}));
        assertEqual(m.get('resets_available'), '3');
        assertEqual(m.get('resets'), '3 resets available');
    });

    it('one reset is singular', () => {
        const s = parseUsage(withGrants({eligible: true, grants: [grant({resets_left: 1})]}), 'Team');
        assertEqual(placeholders(s, renderCtx({now: NOW})).get('resets'), '1 reset available');
    });

    it('no grants → 0', () => {
        const m = placeholders(parseUsage(withGrants(undefined), 'Team'), renderCtx({now: NOW}));
        assertEqual(m.get('resets_available'), '0');
        assertEqual(m.get('resets'), '0 resets available');
    });

    it('uses the injected ngettext', () => {
        const s = parseUsage(withGrants({eligible: true, grants: [grant({resets_left: 1})]}), 'Team');
        const ngettext = (one, many, n) => (n === 1 ? `[${one}]` : `[${many}]`);
        assertEqual(placeholders(s, renderCtx({now: NOW, ngettext})).get('resets'), '[1 reset available]');
    });

    it('a snapshot without resets (fake, old shape) → 0', () => {
        const s = parseUsage(withGrants(undefined), 'Team');
        delete s.resets;
        assertEqual(placeholders(s, renderCtx({now: NOW})).get('resets_available'), '0');
    });
});

describe('notifyRows / resetCredits', () => {
    const R = new Date('2026-06-08T17:00:00Z');
    const s = {
        plan: 'Max 5x',
        session: {utilizationPct: 97, resetsAt: R},
        weekly: {utilizationPct: 40, resetsAt: null},
        sonnet: {utilizationPct: 10, resetsAt: null},
        scoped: [{label: 'Fable', utilizationPct: 50, resetsAt: R}],
        extra: null,
        resets: [{label: 'Launch', resetsLeft: 1, endsAt: R}],
    };

    it('one row per window with a stable key and a translated label', () => {
        const rows = notifyRows(s, renderCtx({_: t => `<${t}>`}));
        assertEqual(rows.map(r => r.key).join(','), 'session,weekly,sonnet,scoped:Fable');
        assertEqual(rows[0].label, '<Session>');
        assertEqual(rows[0].percent, 97);
        assertEqual(rows[0].resetsAt, R);
        assertEqual(rows[3].label, 'Fable');
    });

    it('no Sonnet row when the window is absent', () => {
        assertEqual(notifyRows({...s, sonnet: null, scoped: []}, renderCtx()).length, 2);
    });

    it('grants become {title, expiresAt}', () => {
        const [c] = resetCredits(s);
        assertEqual(c.title, 'Launch');
        assertEqual(c.expiresAt, R);
        assertEqual(resetCredits({...s, resets: undefined}).length, 0);
    });
});

// The shape a verified Ultra account returns, from the upstream fixture
// tests/fixtures/anthropic_usage_ultra_verified.json.
const ULTRA_VERIFIED = JSON.stringify({
    five_hour: null,
    seven_day: {
        utilization: 41.0, resets_at: '2026-05-27T13:00:00.297956+00:00',
        limit_dollars: null, used_dollars: null, remaining_dollars: null, locked_reason: null,
    },
    seven_day_oauth_apps: null,
    seven_day_opus: null,
    seven_day_sonnet: null,
    limits: [
        {kind: 'weekly_all', group: 'weekly', percent: 41, severity: 'normal',
            resets_at: '2026-05-27T13:00:00.297956+00:00', scope: null, is_active: true},
        {kind: 'weekly_scoped', group: 'weekly', percent: 33, severity: 'normal',
            resets_at: '2026-05-27T13:00:00.298122+00:00',
            scope: {model: {id: null, display_name: 'Fable'}, surface: null}, is_active: false},
    ],
});

describe('parseUsage: Ultra without a five-hour limit', () => {
    const now = new Date('2026-05-25T12:00:00Z');

    it('a verified Ultra account has no session window', () => {
        const s = parseUsage(ULTRA_VERIFIED, ULTRA);
        assertEqual(s.session, null);
        assertEqual(s.weekly.utilizationPct, 41);
        assertEqual(s.scoped.length, 1);
        assertEqual(s.scoped[0].label, 'Fable');
        assertEqual(s.scoped[0].utilizationPct, 33);
    });

    it('an absent five_hour on Ultra is also no session window', () => {
        assertEqual(parseUsage(JSON.stringify({seven_day: {utilization: 5}}), ULTRA).session, null);
    });

    it('an unverified Ultra account keeps its temporary five-hour window', () => {
        const s = parseUsage(JSON.stringify({five_hour: {utilization: 12, resets_at: '2026-05-25T15:00:00Z'}, seven_day: {utilization: 5}}), ULTRA);
        assertEqual(s.session.utilizationPct, 12);
    });

    it('every other plan still reads a missing five_hour as idle at 0%', () => {
        for (const plan of ['Max', 'Pro', 'Unknown']) {
            const s = parseUsage(ULTRA_VERIFIED, plan);
            assertEqual(s.session.utilizationPct, 0, plan);
            assertEqual(s.session.resetsAt, null, plan);
        }
    });

    it('peak usage and severity ignore the absent session', () => {
        const s = parseUsage(ULTRA_VERIFIED, ULTRA);
        const peak = peakUsage(s);
        assertEqual(peak.percent, 41);
        assertEqual(peak.resetsAt instanceof Date, true);
        assertEqual(anthropicAdapter.severity(s), Severity.LOW);
    });

    it('the extra-usage fallback still works without a session', () => {
        const s = {...parseUsage(ULTRA_VERIFIED, ULTRA), weekly: win(100), extra: {limitCents: 1000, spentCents: 900}};
        assertEqual(peakUsage(s).percent, 100);
    });

    it('every session_* placeholder is empty', () => {
        const m = placeholders(parseUsage(ULTRA_VERIFIED, ULTRA), renderCtx({now}));
        for (const suffix of ['pct', 'reset', 'elapsed', 'pace', 'pace_indicator', 'pace_pct', 'pace_pts', 'pace_delta', 'pace_abs_delta'])
            assertEqual(m.get(`session_${suffix}`), '', suffix);
        assertEqual(m.get('weekly_pct'), '41');
        assertEqual(substitute('{session_pct}% · {session_reset}', m), '% · ');
    });

    it('a missing sonnet window keeps its 0 / - placeholders', () => {
        const m = placeholders(parseUsage(ULTRA_VERIFIED, ULTRA), renderCtx({now}));
        assertEqual(m.get('sonnet_pct'), '0');
        assertEqual(m.get('sonnet_reset'), '-');
    });

    it('notifyRows leaves the session out', () => {
        const keys = notifyRows(parseUsage(ULTRA_VERIFIED, ULTRA), renderCtx()).map(r => r.key);
        assertEqual(keys.includes('session'), false);
        assertEqual(keys[0], 'weekly');
    });

    it('the cache keeps session: null', () => {
        const back = codec.decode(codec.encode(parseUsage(ULTRA_VERIFIED, ULTRA)));
        assertEqual(back.session, null);
        assertEqual(back.weekly.utilizationPct, 41);
    });
});

const extraOf = (eu) => parseUsage(JSON.stringify({extra_usage: eu}), 'Max').extra;

describe('parseUsage: extra usage status', () => {
    it('enabled → active', () =>
        assertEqual(extraOf({is_enabled: true, monthly_limit: 5000, used_credits: 250}).status, ExtraStatus.ACTIVE));

    it('provider-disabled for credits keeps the spend and the reason visible', () => {
        const e = extraOf({is_enabled: false, monthly_limit: 5000, used_credits: 5000, disabled_reason: 'out_of_credits'});
        assertEqual(e.status, ExtraStatus.OUT_OF_CREDITS);
        assertEqual(e.spentCents, 5000);
        assertEqual(e.limitCents, 5000);
    });

    it('a reached monthly limit, by reason or by flag', () => {
        for (const eu of [
            {disabled_reason: 'monthly_limit_reached'},
            {disabled_reason: 'spend_limit_reached'},
            {spend_limit_reached: true},
        ])
            assertEqual(extraOf({is_enabled: false, used_credits: 900, ...eu}).status, ExtraStatus.MONTHLY_LIMIT_REACHED);
    });

    it('credits once enabled with spend, no reason → unavailable', () =>
        assertEqual(extraOf({is_enabled: false, used_credits: 10, credits_ever_enabled: true}).status, ExtraStatus.UNAVAILABLE));

    it('user-disabled stays hidden, even with a reason', () =>
        assertEqual(extraOf({is_enabled: false, user_disabled: true, used_credits: 10, disabled_reason: 'out_of_credits'}), null));

    it('disabled with no reason and nothing spent stays hidden', () => {
        assertEqual(extraOf({is_enabled: false, used_credits: 0, credits_ever_enabled: true}), null);
        assertEqual(extraOf({is_enabled: false, used_credits: 10}), null);
    });

    it('no usable spend hides the block in any state', () => {
        assertEqual(extraOf({is_enabled: true, monthly_limit: 5000}), null);
        assertEqual(extraOf({is_enabled: false, disabled_reason: 'out_of_credits', used_credits: null}), null);
    });
});

// The real payload upstream pinned: cloud credits present, `spend.balance` null.
const CREDITS_PAYLOAD = JSON.stringify({
    five_hour: {utilization: 12, resets_at: '2026-10-26T15:00:00Z'},
    seven_day: {utilization: 34, resets_at: '2026-11-02T07:00:00Z'},
    iguana_necktie: {utilization: 0.0, resets_at: '2026-11-05T07:59:00+00:00', limit_dollars: 250, used_dollars: 0.0, remaining_dollars: 250.0, locked_reason: null},
    spend: {used: {amount_minor: 0, currency: 'USD', exponent: 2}, limit: {amount_minor: 0, currency: 'USD', exponent: 2},
        percent: 0, severity: 'normal', enabled: false, disabled_reason: 'org_level_disabled_until', balance: null},
});

const withBlocks = (blocks) => parseUsage(JSON.stringify({five_hour: {utilization: 5}, ...blocks}), 'Max');

describe('parseUsage: cloud session credits', () => {
    it('the real payload lifts the cloud credits and no usage balance', () => {
        const s = parseUsage(CREDITS_PAYLOAD, 'Max');
        assertEqual(s.cloudCredits.limitCents, 25000);
        assertEqual(s.cloudCredits.remainingCents, 25000);
        assertEqual(s.cloudCredits.expiresAt.toISOString(), '2026-11-05T07:59:00.000Z');
        assertEqual(s.cloudCredits.locked, false);
        assertEqual(s.usageCredits, null);
        assertEqual(s.session.utilizationPct, 12);
        assertEqual(s.weekly.utilizationPct, 34);
    });

    it('carries the remaining after spend', () => {
        const c = withBlocks({iguana_necktie: {limit_dollars: 250, used_dollars: 100, remaining_dollars: 150}}).cloudCredits;
        assertEqual(c.limitCents, 25000);
        assertEqual(c.remainingCents, 15000);
    });

    it('drift degrades the block to null, never the response', () => {
        for (const block of [
            undefined, null,
            {limit_dollars: 0, remaining_dollars: 250},
            {limit_dollars: 250, remaining_dollars: -5},
            {limit_dollars: 'a lot', remaining_dollars: 250},
            {limit_dollars: 250, remaining_dollars: null},
            [1, 2], 'hostile',
            {limit_dollars: 1e300, remaining_dollars: 1},
            {limit_dollars: 0.004, remaining_dollars: 0.001},
        ]) {
            const s = withBlocks(block === undefined ? {} : {iguana_necktie: block});
            assertEqual(s.cloudCredits, null, JSON.stringify(block));
            assertEqual(s.session.utilizationPct, 5);
        }
    });

    it('an unparseable reset is no expiry, the credits stay', () => {
        const c = withBlocks({iguana_necktie: {limit_dollars: 250, remaining_dollars: 250, resets_at: 'soon'}}).cloudCredits;
        assertEqual(c.expiresAt, null);
        assertEqual(c.limitCents, 25000);
    });

    it('a non-empty locked_reason locks the credits; its text is not kept', () => {
        const s = withBlocks({iguana_necktie: {limit_dollars: 250, remaining_dollars: 250, locked_reason: '<b>org_migrating</b>'}});
        assertEqual(s.cloudCredits.locked, true);
        assertEqual(codec.encode(s).includes('org_migrating'), false);
        for (const reason of ['', 42, [1]])
            assertEqual(withBlocks({iguana_necktie: {limit_dollars: 250, remaining_dollars: 250, locked_reason: reason}}).cloudCredits.locked, false);
    });
});

describe('dollarsToCents', () => {
    it('rounds monetary ties up in exact arithmetic', () => {
        for (const [v, want] of [[1.005, 101], [0.004, 0], [149.995, 15000], [250, 25000], [0.005, 1], [19.99, 1999], [250.1, 25010]])
            assertEqual(dollarsToCents(v), want, String(v));
    });
    it('reads negative zero as an exhausted zero', () => assertEqual(dollarsToCents(-0), 0));
    it('rejects what cents cannot hold', () => {
        assertEqual(dollarsToCents(-5), null);
        assertEqual(dollarsToCents(Infinity), null);
        assertEqual(dollarsToCents(1e13), 1e15);
        assertEqual(dollarsToCents(1e14), null);
        assertEqual(dollarsToCents('250'), null);
    });
});

describe('parseUsage: usage credits (spend.balance)', () => {
    it('shape (a): minor units with their own scale; spend.auto_reload first', () => {
        const u = withBlocks({spend: {balance: {amount_minor: 1500, currency: 'USD', exponent: 2}, auto_reload: {enabled: true}}}).usageCredits;
        assertEqual(u.amountMinor, 1500);
        assertEqual(u.decimalPlaces, 2);
        assertEqual(u.currency, 'USD');
        assertEqual(u.autoReload, true);
    });

    it('shape (a): a zero-exponent currency is not divided by 100', () => {
        const u = withBlocks({spend: {balance: {amount_minor: 500.0, currency: 'KRW', exponent: 0.0}, auto_reload: null}}).usageCredits;
        assertEqual(u.amountMinor, 500);
        assertEqual(u.decimalPlaces, 0);
        assertEqual(u.autoReload, null);
    });

    it('shape (b): USD cents with the auto-reload flag nested in the balance', () => {
        const u = withBlocks({spend: {balance: {amount: 750, currency: 'USD', auto_reload_settings: {enabled: false}}, auto_reload: null}}).usageCredits;
        assertEqual(u.amountMinor, 750);
        assertEqual(u.decimalPlaces, 2);
        assertEqual(u.autoReload, false);
    });

    it('spend.auto_reload wins over the nested flag', () => {
        const u = withBlocks({spend: {balance: {amount: 750, currency: 'USD', auto_reload_settings: {enabled: false}}, auto_reload: {enabled: true}}}).usageCredits;
        assertEqual(u.autoReload, true);
    });

    it('an incomplete shape (a) falls back to a complete shape (b)', () => {
        const u = withBlocks({spend: {balance: {amount_minor: 5, amount: 100, currency: 'USD'}}}).usageCredits;
        assertEqual(u.amountMinor, 100);
        assertEqual(u.decimalPlaces, 2);
    });

    it('an untyped auto-reload flag is dropped, the balance kept', () => {
        const u = withBlocks({spend: {balance: {amount: 750, currency: 'USD', auto_reload_settings: {enabled: 'on'}}, auto_reload: 7}}).usageCredits;
        assertEqual(u.amountMinor, 750);
        assertEqual(u.autoReload, null);
    });

    it('balances we cannot express are absent, not zero', () => {
        for (const spend of [
            {balance: null},
            {balance: {amount: 500, currency: 'BRL'}},
            {balance: {amount_minor: 5, currency: 'USD', exponent: 5}},
            {balance: 42},
            {balance: {dollars: 4}},
            {balance: {amount_minor: 5, exponent: 2}},
            null, [1], 'hostile',
            {balance: 'not a balance', auto_reload: {enabled: 'on'}},
        ]) {
            const s = withBlocks({spend});
            assertEqual(s.usageCredits, null, JSON.stringify(spend));
            assertEqual(s.session.utilizationPct, 5);
        }
    });
});

describe('parseUsage: a number JSON cannot hold', () => {
    it('loses only its own block, never the response', () => {
        const s = parseUsage('{"five_hour":{"utilization":5},'
            + '"iguana_necktie":{"limit_dollars":1e400,"remaining_dollars":1},'
            + '"spend":{"balance":{"amount_minor":1e400,"currency":"USD","exponent":2}}}', 'Max');
        assertEqual(s.session.utilizationPct, 5);
        assertEqual(s.cloudCredits, null);
        assertEqual(s.usageCredits, null);
    });
});

describe('cache: new Anthropic fields', () => {
    it('round-trips status, cloud credits and usage credits', () => {
        const s = parseUsage(JSON.stringify({
            ...JSON.parse(CREDITS_PAYLOAD),
            extra_usage: {is_enabled: false, used_credits: 10, disabled_reason: 'out_of_credits'},
            spend: {balance: {amount: 750, currency: 'USD'}},
        }), 'Max');
        const back = codec.decode(codec.encode(s));
        assertEqual(back.extra.status, ExtraStatus.OUT_OF_CREDITS);
        assertEqual(back.cloudCredits.expiresAt instanceof Date, true);
        assertEqual(back.usageCredits.amountMinor, 750);
    });
    it('a version 2 cache is refused', () =>
        assertThrows(() => codec.decode(JSON.stringify({cacheVersion: 2, snapshot: {}})), SchemaError));
});

describe('credsPlanLabel: current plan names', () => {
    const label = (subscriptionType, rateLimitTier) => credsPlanLabel({subscriptionType, rateLimitTier});

    it('Ultra needs both a max subscription and a 20x tier', () => {
        assertEqual(label('max', 'default_claude_max_20x'), 'Ultra');
        assertEqual(label('MAX', 'default_claude_max_20x'), 'Ultra');
    });
    it('Max 5x is now plain Max', () => assertEqual(label('max', 'default_claude_max_5x'), 'Max'));
    it('a 20x tier on another subscription is not Ultra', () => assertEqual(label('team', 'default_claude_max_20x'), 'Team'));
    it('Pro stays Pro', () => assertEqual(label('pro', ''), 'Pro'));
    it('an empty subscription is Unknown', () => assertEqual(label('', 'default_claude_max_20x'), 'Unknown'));
    it('no oauth at all is Unknown', () => assertEqual(credsPlanLabel(null), 'Unknown'));
});

system.exit(summary());
