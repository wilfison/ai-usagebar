import system from 'system';

import {parseUsage, SESSION_MS, WEEKLY_MS} from '../../../../lib/vendors/openai/parser.js';
import {openaiAdapter} from '../../../../lib/vendors/openai/adapter.js';
import {substitute} from '../../../../lib/format.js';
import {Severity} from '../../../../lib/severity.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';
import {creditText, peakUsage, placeholders, notifyRows, resetCredits} from '../../../../lib/vendors/openai/readings.js';

const REAL = JSON.stringify({
    user_id: 'u', account_id: 'a', email: 'e',
    plan_type: 'plus',
    rate_limit: {
        allowed: true, limit_reached: false,
        primary_window: {used_percent: 1, limit_window_seconds: 18000, reset_at: 1779597324},
        secondary_window: {used_percent: 0, limit_window_seconds: 604800, reset_at: 1780184124},
    },
});

describe('openaiSeverity', () => {
    it('picks the worst window', () => {
        const s = parseUsage(JSON.stringify({
            rate_limit: {primary_window: {used_percent: 10}, secondary_window: {used_percent: 95}},
        }), null);
        assertEqual(openaiAdapter.severity(s), Severity.CRITICAL);
    });
});

describe('openaiSeverity: absent windows', () => {
    it('ignores absent windows and still counts code review', () => {
        const s = parseUsage(JSON.stringify({
            rate_limit: {primary_window: {used_percent: 10, limit_window_seconds: 604800}},
            code_review_rate_limit: {primary_window: {used_percent: 95}},
        }), null);
        assertEqual(openaiAdapter.severity(s), Severity.CRITICAL);
        assertEqual(peakUsage(s).percent, 95);
    });

    it('reports no percentage when no window is present', () => {
        const p = peakUsage(parseUsage('{}', null));
        assertEqual(p.percent, null);
        assertEqual(p.resetsAt, null);
    });
});

describe('peakUsage', () => {
    it('returns the peak percent and the winning window resets_at', () => {
        const s = parseUsage(JSON.stringify({
            rate_limit: {
                primary_window: {used_percent: 10, reset_at: 1779597324},
                secondary_window: {used_percent: 95, reset_at: 1780184124},
            },
        }), null);
        const p = peakUsage(s);
        assertEqual(p.percent, 95);
        assertEqual(p.resetsAt, s.weekly.resetsAt);
    });
});

describe('placeholders', () => {
    const now = new Date('2026-06-05T00:00:00Z');

    it('renders the shared cross-vendor format', () => {
        const s = parseUsage(REAL, null);
        assertEqual(substitute('{session_pct}% · {session_reset}', placeholders(s, renderCtx({now}))),
            `1% · ${placeholders(s, renderCtx({now})).get('session_reset')}`);
    });

    it('emits the oai_* family with credit balance n/a when absent', () => {
        const m = placeholders(parseUsage(REAL, null), renderCtx({now}));
        assertEqual(m.get('oai_plan'), 'ChatGPT Plus');
        assertEqual(m.get('oai_session_pct'), '1');
        assertEqual(m.get('oai_code_review_pct'), '0');
        assertEqual(m.get('oai_credit_balance'), 'n/a');
        assertEqual(m.get('oai_local_msgs'), '');
    });
});

describe('placeholders: absent windows', () => {
    const now = new Date('2026-06-05T00:00:00Z');

    it('resolves the weekly family to empty when the weekly window is absent', () => {
        const m = placeholders(parseUsage(JSON.stringify({
            rate_limit: {primary_window: {used_percent: 7, limit_window_seconds: 18000}},
        }), null), renderCtx({now}));
        assertEqual(m.get('oai_session_pct'), '7');
        assertEqual(m.get('oai_weekly_pct'), '');
        assertEqual(m.get('weekly_pct'), '');
        assertEqual(m.get('oai_weekly_reset'), '');
        assertEqual(m.get('oai_weekly_pace'), '');
    });

    it('resolves the session family to empty for a weekly-only response', () => {
        const m = placeholders(parseUsage(JSON.stringify({
            rate_limit: {primary_window: {used_percent: 66, limit_window_seconds: 604800}},
        }), null), renderCtx({now}));
        assertEqual(m.get('session_pct'), '');
        assertEqual(m.get('oai_session_reset'), '');
        assertEqual(m.get('oai_weekly_pct'), '66');
    });
});

const PACE_NOW = new Date('2026-06-05T12:00:00Z');
const halfway = windowMs => new Date(PACE_NOW.getTime() + windowMs / 2);

describe('placeholders: session_/weekly_ pace aliases', () => {
    const snap = {
        plan: 'ChatGPT Plus',
        session: {utilizationPct: 60, resetsAt: halfway(SESSION_MS), windowMs: SESSION_MS},
        weekly: {utilizationPct: 20, resetsAt: halfway(WEEKLY_MS), windowMs: WEEKLY_MS},
        codeReview: null,
        credits: null,
    };
    const m = placeholders(snap, renderCtx({now: PACE_NOW}));

    it('mirror the oai_ keys', () => {
        assertEqual(m.get('session_elapsed'), m.get('oai_session_elapsed'));
        assertEqual(m.get('session_elapsed'), '50');
        assertEqual(m.get('session_pace'), '↑');
        assertEqual(m.get('weekly_elapsed'), '50');
        assertEqual(m.get('weekly_pace'), '↓');
    });

    it('extra limits and unavailable models are empty without any', () => {
        assertEqual(m.get('oai_extra_limits'), '');
        assertEqual(m.get('oai_unavailable_models'), '');
    });

    it('extra limits name each limit with its highest window', () => {
        const w = utilizationPct => ({utilizationPct, resetsAt: null, windowMs: WEEKLY_MS});
        const filled = placeholders({
            ...snap,
            additionalLimits: [{name: 'Spark', session: w(12), weekly: w(34)}, {name: 'gpt-reserve', session: null, weekly: w(71)}],
            unavailableModels: [{model: 'gpt-6-astra', availableAt: null}, {model: 'gpt-7', availableAt: null}],
        }, renderCtx({now: PACE_NOW}));
        assertEqual(filled.get('oai_extra_limits'), 'Spark 34% · gpt-reserve 71%');
        assertEqual(filled.get('oai_unavailable_models'), 'gpt-6-astra, gpt-7');
    });

    it('a window at its cap shows no pace glyph', () => {
        const capped = placeholders({...snap, session: {...snap.session, utilizationPct: 100}}, renderCtx({now: PACE_NOW}));
        assertEqual(capped.get('session_pace'), '');
        assertEqual(capped.get('oai_session_pace'), '');
    });
});

describe('readings: individual spending limit', () => {
    const now = new Date('2026-06-05T00:00:00Z');
    const resetAt = Math.floor(now.getTime() / 1000) + 3600;
    const usage = extra => parseUsage(JSON.stringify({plan_type: 'business', spend_control: {individual_limit: {used_percent: 90, reset_at: resetAt}}, ...extra}), null);

    it('counts in the peak and the severity', () => {
        const s = usage({rate_limit: {primary_window: {used_percent: 12, limit_window_seconds: 18000}}});
        assertEqual(peakUsage(s).percent, 90);
        assertEqual(openaiAdapter.severity(s), Severity.CRITICAL);
    });

    it('fills its own tokens, and the session ones only with no window', () => {
        const alone = placeholders(usage({}), renderCtx({now}));
        assertEqual(alone.get('oai_spend_pct'), '90');
        assertEqual(alone.get('oai_spend_reset'), '1h 00m');
        assertEqual(substitute('{session_pct}% · {session_reset}', alone), '90% · 1h 00m');
        assertEqual(alone.get('session_pace'), '');

        const withSession = placeholders(usage({rate_limit: {primary_window: {used_percent: 12, limit_window_seconds: 18000}}}), renderCtx({now}));
        assertEqual(withSession.get('session_pct'), '12');
        assertEqual(withSession.get('oai_spend_pct'), '90');
    });

    it('its tokens are empty without a limit', () => {
        const m = placeholders(parseUsage(REAL, null), renderCtx({now}));
        assertEqual(m.get('oai_spend_pct'), '');
        assertEqual(m.get('oai_spend_reset'), '');
    });

    it('is a notify row, so it alerts and draws a trend like a window', () => {
        const rows = notifyRows(usage({}), renderCtx({now}));
        assertEqual(rows.length, 1);
        assertEqual(rows[0].key, 'spend');
        assertEqual(rows[0].label, 'Individual limit');
        assertEqual(rows[0].percent, 90);
        assertEqual('windowMs' in rows[0], false);
    });
});

describe('notifyRows / resetCredits', () => {
    const w = pct => ({utilizationPct: pct, resetsAt: null, windowMs: WEEKLY_MS});

    it('rows only for the windows present', () => {
        const rows = notifyRows({plan: 'x', session: null, weekly: w(98), codeReview: w(10), credits: null}, renderCtx());
        assertEqual(rows.map(r => r.key).join(','), 'weekly,code-review');
        assertEqual(rows[0].label, 'Codex weekly');
        assertEqual(rows[0].percent, 98);
    });

    it('credits come from resetCredits, [] when absent', () => {
        const credits = [{title: 'T', expiresAt: null}];
        assertEqual(resetCredits({resetCredits: {available: 1, credits}}), credits);
        assertEqual(resetCredits({}).length, 0);
    });
});

describe('placeholders: credit balance', () => {
    it('oai_credit_balance is written as a number, and a text as it came', () => {
        const s = parseUsage('{"credits":{"balance":"62500","has_credits":true,"unlimited":false}}', null);
        assertEqual(placeholders(s, renderCtx({now: new Date()})).get('oai_credit_balance'), '62,500');
        assertEqual(creditText(-1234.5), '-1,234.5');
        assertEqual(creditText('lots'), 'lots');
    });
    it('the message estimates stay available as placeholders', () => {
        const s = parseUsage('{"credits":{"balance":1,"approx_local_messages":[100,200],"approx_cloud_messages":[30,50]}}', null);
        const m = placeholders(s, renderCtx({now: new Date()}));
        assertEqual(m.get('oai_local_msgs'), '100-200');
        assertEqual(m.get('oai_cloud_msgs'), '30-50');
    });
});

system.exit(summary());
