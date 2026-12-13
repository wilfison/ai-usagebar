import system from 'system';

import {namedLimits, unavailableModels, limitPeak} from '../../../../lib/vendors/openai/limits.js';
import {parseUsage, codec, SESSION_MS, WEEKLY_MS} from '../../../../lib/vendors/openai/parser.js';
import {describe, it, assertEqual, assertDeepEqual, assertThrows, summary} from '../../../_assert.js';

// Field names and nesting as in a live wham/usage response (upstream's test); the numbers are made up.
const LIVE = JSON.stringify({
    plan_type: 'pro',
    rate_limit: {
        allowed: true, limit_reached: false,
        primary_window: {used_percent: 5, limit_window_seconds: 604800, reset_after_seconds: 400000, reset_at: 1789000000},
        secondary_window: null,
    },
    code_review_rate_limit: null,
    additional_rate_limits: [
        {
            limit_name: 'GPT-5.3-Codex-Spark', metered_feature: 'codex_bengalfox',
            rate_limit: {
                primary_window: {used_percent: 12, limit_window_seconds: 18000, reset_at: 1788000000},
                secondary_window: {used_percent: 34, limit_window_seconds: 604800, reset_at: 1789500000},
            },
            normal_model_slug: null,
        },
        {
            limit_name: 'gpt-reserve', metered_feature: 'base_model_inference',
            rate_limit: {primary_window: {used_percent: 71, limit_window_seconds: 604800, reset_at: 1789500000}, secondary_window: null},
        },
    ],
    model_usage: {
        'gpt-6-astra': {available: false, available_at: '2026-09-05T22:00:00Z', credits_would_enable: false},
        'gpt-5.3-codex': {available: true, available_at: null},
    },
});

describe('parseUsage: named limits and unavailable models', () => {
    const snap = parseUsage(LIVE, null);

    it('leaves the main window as it was', () => {
        assertEqual(snap.session, null);
        assertEqual(snap.weekly.utilizationPct, 5);
    });

    it('reads each named limit with its own windows', () => {
        assertEqual(snap.additionalLimits.length, 2);
        const [spark, reserve] = snap.additionalLimits;
        assertEqual(spark.name, 'GPT-5.3-Codex-Spark');
        assertEqual(spark.session.utilizationPct, 12);
        assertEqual(spark.session.windowMs, SESSION_MS);
        assertEqual(spark.weekly.utilizationPct, 34);
        assertEqual(spark.weekly.resetsAt.getTime(), 1789500000 * 1000);
        // A 7d window in the primary slot is still the weekly one.
        assertEqual(reserve.name, 'gpt-reserve');
        assertEqual(reserve.session, null);
        assertEqual(reserve.weekly.utilizationPct, 71);
        assertEqual(reserve.weekly.windowMs, WEEKLY_MS);
    });

    it('keeps only the unavailable model', () => {
        assertEqual(snap.unavailableModels.length, 1);
        assertEqual(snap.unavailableModels[0].model, 'gpt-6-astra');
        assertEqual(snap.unavailableModels[0].availableAt.toISOString(), '2026-09-05T22:00:00.000Z');
    });

    it('an account with neither has two empty lists', () => {
        for (const body of ['{"plan_type":"plus"}', '{"additional_rate_limits":null,"model_usage":null}']) {
            const s = parseUsage(body, null);
            assertDeepEqual(s.additionalLimits, []);
            assertDeepEqual(s.unavailableModels, []);
        }
    });

    it('survives the cache round trip with its dates', () => {
        const back = codec.decode(codec.encode(snap, 'account:a'), 'account:a');
        assertDeepEqual(back.additionalLimits, snap.additionalLimits);
        assertEqual(back.unavailableModels[0].availableAt instanceof Date, true);
    });
});

const WEEK = {used_percent: 40, limit_window_seconds: 604800};
const classify = rl => parseUsage(JSON.stringify({rate_limit: rl}), null);

describe('namedLimits', () => {
    it('falls back to the metered feature for a missing or blank name', () => {
        const out = namedLimits([
            {metered_feature: 'base_model_inference', rate_limit: {primary_window: WEEK}},
            {limit_name: '  ', metered_feature: 'other', rate_limit: {primary_window: WEEK}},
        ], classify);
        assertDeepEqual(out.map(l => l.name), ['base_model_inference', 'other']);
    });

    it('drops an entry with no name, no rate limit or no window', () => {
        const out = namedLimits([
            {rate_limit: {primary_window: WEEK}},
            {limit_name: 'no-limit'},
            {limit_name: 'no-window', rate_limit: {primary_window: null, secondary_window: null}},
            null,
            'text',
        ], classify);
        assertDeepEqual(out, []);
    });

    it('drops an entry the window reader refuses, and keeps the others', () => {
        const out = namedLimits([
            {limit_name: 'twice', rate_limit: {primary_window: WEEK, secondary_window: WEEK}},
            {limit_name: 'bad-pct', rate_limit: {primary_window: {used_percent: 400}}},
            {limit_name: 'fine', rate_limit: {primary_window: WEEK}},
        ], classify);
        assertDeepEqual(out.map(l => l.name), ['fine']);
    });

    it('lets any other failure through', () => {
        assertThrows(() => namedLimits([{limit_name: 'x', rate_limit: {}}], () => {
            throw new TypeError('bug');
        }));
    });

    it('strips control characters from the name and caps its length', () => {
        const [limit] = namedLimits([{limit_name: `a\u001bb${'x'.repeat(200)}`, rate_limit: {primary_window: WEEK}}], classify);
        assertEqual(limit.name.includes('\u001b'), false);
        assertEqual(limit.name.length <= 64, true);
    });

    it('a null or absent list is empty', () => {
        assertDeepEqual(namedLimits(null, classify), []);
        assertDeepEqual(namedLimits(undefined, classify), []);
    });
});

describe('unavailableModels', () => {
    it('ignores a model that states nothing or is available', () => {
        assertDeepEqual(unavailableModels({a: {}, b: {available: true}, c: null, d: {available: 'false'}}), []);
    });

    it('sorts by model and reads an absent return time as null', () => {
        const out = unavailableModels({zeta: {available: false}, alpha: {available: false, available_at: 'soon'}});
        assertDeepEqual(out, [{model: 'alpha', availableAt: null}, {model: 'zeta', availableAt: null}]);
    });

    it('a null or absent map is empty', () => {
        assertDeepEqual(unavailableModels(null), []);
        assertDeepEqual(unavailableModels(undefined), []);
    });
});

describe('limitPeak', () => {
    it('is the higher of the two windows', () => {
        assertEqual(limitPeak({session: {utilizationPct: 12}, weekly: {utilizationPct: 34}}), 34);
        assertEqual(limitPeak({session: null, weekly: {utilizationPct: 71}}), 71);
        assertEqual(limitPeak({session: null, weekly: null}), 0);
    });
});

system.exit(summary());
