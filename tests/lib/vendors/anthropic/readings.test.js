import system from 'system';

import {parseUsage} from '../../../../lib/vendors/anthropic/parser.js';
import {anthropicAdapter} from '../../../../lib/vendors/anthropic/adapter.js';
import {Severity} from '../../../../lib/severity.js';
import {substitute} from '../../../../lib/format.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';
import {peakUsage, placeholders, resetsAvailable, notifyRows, resetCredits} from '../../../../lib/vendors/anthropic/readings.js';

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
        const out = substitute('{session_pct}% · {session_reset}', placeholders(s, renderCtx({now})));
        assertEqual(out, '42% · 1h 30m');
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
    });

    it('scoped tokens describe the first model-scoped weekly window', () => {
        // 5d 2h left of 7d: 27% elapsed.
        const fable = {label: 'Fable', utilizationPct: 84, resetsAt: new Date(now.getTime() + (5 * 24 + 2) * 3600 * 1000)};
        const other = {label: 'Other', utilizationPct: 1, resetsAt: null};
        const m = placeholders({...s, scoped: [fable, other]}, renderCtx({now}));
        assertEqual(m.get('scoped_model'), 'Fable');
        assertEqual(m.get('scoped_pct'), '84');
        assertEqual(m.get('scoped_reset'), '5d 2h');
        assertEqual(m.get('scoped_elapsed'), '27');
        assertEqual(m.get('scoped_pace'), '↑');
        assertEqual(m.get('scoped_pace_pts'), '57pts ahead');
    });

    it('without a scoped window the scoped tokens are neutral', () => {
        for (const snap of [s, {...s, scoped: []}]) {
            const m = placeholders(snap, renderCtx({now}));
            assertEqual(m.get('scoped_model'), '');
            assertEqual(m.get('scoped_pct'), '0');
            assertEqual(m.get('scoped_reset'), '-');
            assertEqual(m.get('scoped_elapsed'), '0');
        }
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

system.exit(summary());
