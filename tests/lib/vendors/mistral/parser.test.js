import system from 'system';

import {
    parseBudget, parseSubscription, codec,
    placeholders, notifyRows, peakUsage, BUDGET_URL,
} from '../../../../lib/vendors/mistral/parser.js';
import {keyTarget} from '../../../../lib/vendors/parse-common.js';
import {describe, it, assertEqual, assertThrows, summary} from '../../../_assert.js';
import {budget, SUBSCRIPTION} from './fixtures.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const SUB = parseSubscription(SUBSCRIPTION);
const errorOf = fn => {
    try {
        fn();
    } catch (e) {
        return e.message;
    }
    return '';
};

describe('parseBudget', () => {
    it('projects both budgets and the plan', () => {
        const s = parseBudget(budget(), SUB);
        assertEqual(s.plan, 'EDU');
        assertEqual(s.api.utilizationPct, 16);
        assertEqual(s.vibe.utilizationPct, 0);
        assertEqual(s.apiBudget, 15);
        assertEqual(s.vibeBudget, 150);
        assertEqual(s.currency, 'USD');
        assertEqual(s.api.resetsAt.toISOString(), '2026-12-01T00:00:00.000Z');
        assertEqual(s.api.windowMs, null);
        assertEqual(s.apiPayg, false);
        assertEqual(s.vibePayg, false);
    });
    it('without api_budget only the vibe window remains', () => {
        const s = parseBudget(budget(b => {
            delete b.api_budget;
        }), SUB);
        assertEqual(s.api, null);
        assertEqual(s.apiBudget, null);
        assertEqual(s.vibe.utilizationPct, 0);
    });
    it('a response without currency falls back to USD', () => {
        const s = parseBudget('{"api_budget":{"usage_percentage":16.0,"initial_budget":10.0},"vibe_budget":{"usage_percentage":0.0,"initial_budget":150.0}}');
        assertEqual(s.currency, 'USD');
    });
    it('a euro account keeps its currency', () => {
        assertEqual(parseBudget(budget(b => {
            b.api_budget.currency = 'EUR';
            b.vibe_budget.currency = 'EUR';
        })).currency, 'EUR');
    });
    it('a missing subscription keeps the budgets and leaves the plan empty', () => {
        const s = parseBudget(budget(), null);
        assertEqual(s.plan, null);
        assertEqual(s.api.utilizationPct, 16);
        assertEqual(parseSubscription('nope'), null);
    });
    it('subscription payg flags back up the budget flags', () => {
        const s = parseBudget(budget(), parseSubscription('{"plan_name":"Pro","payg_enabled":true,"vibe_payg_enabled":true}'));
        assertEqual(s.apiPayg, true);
        assertEqual(s.vibePayg, true);
    });
    it('the API payg fallback needs an API window', () => {
        const s = parseBudget(budget(b => {
            delete b.api_budget;
        }), parseSubscription('{"plan_name":"Pro","payg_enabled":true}'));
        assertEqual(s.apiPayg, false);
    });
    it('over budget clamps to a full meter', () => {
        assertEqual(parseBudget(budget(b => {
            b.api_budget.usage_percentage = 140;
        })).api.utilizationPct, 100);
    });
    it('a negative percentage or allowance is a schema error', () => {
        assertEqual(errorOf(() => parseBudget(budget(b => {
            b.api_budget.usage_percentage = -1;
        }))).includes('non-negative'), true);
        assertEqual(errorOf(() => parseBudget(budget(b => {
            b.vibe_budget.initial_budget = -1;
        }))).includes('allowance'), true);
    });
    it('a bad or mismatched currency is a schema error', () => {
        assertEqual(errorOf(() => parseBudget(budget(b => {
            b.api_budget.currency = 'usd';
        }))).includes('currency'), true);
        assertEqual(errorOf(() => parseBudget(budget(b => {
            b.vibe_budget.currency = 'EUR';
        }))).includes('different currencies'), true);
    });
    it('a bad reset is a schema error, a missing one is fine', () => {
        assertEqual(errorOf(() => parseBudget(budget(b => {
            b.api_budget.reset_at = 'not-a-time';
        }))).includes('RFC 3339'), true);
        assertEqual(parseBudget(budget(b => {
            delete b.api_budget.reset_at;
        })).api.resetsAt, null);
    });
    it('no vibe_budget is a schema error', () => {
        assertThrows(() => parseBudget('{"api_budget":{"usage_percentage":1,"initial_budget":1}}'));
    });
});

describe('cache', () => {
    const T = keyTarget(BUDGET_URL, 'key-a');
    it('round-trips without the key', () => {
        const text = codec.encode(parseBudget(budget(), SUB), T);
        assertEqual(text.includes('key-a'), false);
        const back = codec.decode(text, T);
        assertEqual(back.api.utilizationPct, 16);
        assertEqual(back.plan, 'EDU');
        assertEqual(back.vibe.resetsAt.getTime(), Date.parse('2026-12-01T00:00:00Z'));
    });
    it('another key\'s cache is rejected', () => {
        assertThrows(() => codec.decode(codec.encode(parseBudget(budget()), T), keyTarget(BUDGET_URL, 'key-b')));
    });
});

describe('placeholders', () => {
    const now = new Date('2026-11-20T00:00:00Z');
    it('session is the API budget, weekly Vibe Code, no pace', () => {
        const m = placeholders(parseBudget(budget(), SUB), renderCtx({now}));
        assertEqual(m.get('session_pct'), '16');
        assertEqual(m.get('weekly_pct'), '0');
        assertEqual(m.get('session_elapsed'), '0');
        assertEqual(m.get('session_pace'), '');
        assertEqual(m.get('mis_api_pct'), '16');
        assertEqual(m.get('mis_vibe_pct'), '0');
        assertEqual(m.get('mis_api_budget'), '$15.00');
        assertEqual(m.get('mis_vibe_budget'), '$150.00');
        assertEqual(m.get('mis_payg'), 'off');
        assertEqual(m.get('mis_plan'), 'EDU');
        assertEqual(m.get('plan'), 'EDU');
        assertEqual(m.get('mis_api_reset').length > 0, true);
    });
    it('without the API budget its tokens are empty and the plan falls back', () => {
        const m = placeholders(parseBudget(budget(b => {
            delete b.api_budget;
        })), renderCtx({now}));
        assertEqual(m.get('mis_api_pct'), '');
        assertEqual(m.get('mis_api_budget'), '');
        assertEqual(m.get('session_pct'), '0');
        assertEqual(m.get('session_reset'), '-');
        assertEqual(m.get('plan'), 'Mistral');
        assertEqual(m.get('mis_plan'), '');
    });
});

describe('notifyRows / peak', () => {
    it('both budgets notify', () => {
        assertEqual(notifyRows(parseBudget(budget()), renderCtx()).map(r => `${r.key}:${r.percent}`).join(','), 'api:16,vibe:0');
    });
    it('the peak is the busier budget', () => assertEqual(peakUsage(parseBudget(budget())).percent, 16));
});

system.exit(summary());
