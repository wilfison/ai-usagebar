import system from 'system';

import {
    parseUsage, peakUsage, placeholders, fakeSnapshot, pct,
    humanizeLevel, planLabelFromMe, codec,
    WEEKLY_MS, WINDOW_MS, SchemaError, notifyRows, CACHE_VERSION,
} from '../../../../lib/vendors/kimi/parser.js';
import {kimiAdapter} from '../../../../lib/vendors/kimi/adapter.js';
import {substitute} from '../../../../lib/format.js';
import {Severity} from '../../../../lib/severity.js';
import {describe, it, assertEqual, assertThrows, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const STRING_NUMS = JSON.stringify({
    user: {membership: {level: 'LEVEL_INTERMEDIATE'}},
    usage: {limit: '100', used: '26', remaining: '74', resetTime: '2026-02-11T17:32:50.757941Z'},
    limits: [
        {
            window: {duration: 300, timeUnit: 'TIME_UNIT_MINUTE'},
            detail: {limit: '100', used: '15', remaining: '85', resetTime: '2026-02-07T12:32:50.757941Z'},
        },
    ],
});

const MONTHLY = JSON.stringify({
    user: {membership: {level: 'LEVEL_INTERMEDIATE'}},
    usages: {
        limit_month_total: {used_ratio: 0.426, reset_time: '2026-10-15T00:00:00Z'},
        limit_month_code: {used_ratio: 0.9},
        limit_5h: {used_ratio: 0.99},
    },
    limits: [{window: {duration: 300, timeUnit: 'TIME_UNIT_MINUTE'}, detail: {limit: 100, used: 15, remaining: 85}}],
});

describe('parseUsage', () => {
    it('parses the representative shape (string numbers)', () => {
        const s = parseUsage(STRING_NUMS);
        assertEqual(s.plan, 'Intermediate');
        assertEqual(s.monthly, null);
        assertEqual(s.weekly.utilizationPct, 26);
        assertEqual(s.weekly.resetsAt instanceof Date, true);
        assertEqual(s.weekly.windowMs, WEEKLY_MS);
        assertEqual(s.window.utilizationPct, 15);
        assertEqual(s.window.resetsAt instanceof Date, true);
        assertEqual(s.window.windowMs, WINDOW_MS);
    });

    it('accepts a Uint8Array body and numeric JSON numbers', () => {
        const s = parseUsage(new TextEncoder().encode(JSON.stringify({
            user: {membership: {level: 'LEVEL_ADVANCED'}},
            usage: {limit: 500, used: 123, remaining: 377},
            limits: [{window: {duration: 300, timeUnit: 'TIME_UNIT_MINUTE'}, detail: {limit: 200, used: 50, remaining: 150}}],
        })));
        assertEqual(s.plan, 'Advanced');
        assertEqual(s.weekly.utilizationPct, 25); // 123 of 500
        assertEqual(s.window.utilizationPct, 25); // 50 of 200
    });

    it('missing user + limits → plan null, no window', () => {
        const s = parseUsage('{"usage":{"limit":"100","used":"26","remaining":"74"}}');
        assertEqual(s.plan, null);
        assertEqual(s.weekly.utilizationPct, 26);
        assertEqual(s.weekly.resetsAt, null);
        assertEqual(s.window, null);
    });

    it('derives used from limit - remaining', () => {
        assertEqual(parseUsage('{"usage":{"limit":"100","remaining":"74"}}').weekly.utilizationPct, 26);
    });

    it('derives remaining from limit - used', () => {
        assertEqual(parseUsage('{"usage":{"limit":"100","used":"26"}}').weekly.utilizationPct, 26);
    });

    it('keeps the counts, deriving the one that is missing', () => {
        const counts = body => {
            const w = parseUsage(body).weekly;
            return [w.used, w.limit, w.remaining].join('/');
        };
        assertEqual(counts('{"usage":{"limit":"500","used":"123","remaining":"377"}}'), '123/500/377');
        assertEqual(counts('{"usage":{"limit":100,"used":26}}'), '26/100/74');
        assertEqual(counts('{"usage":{"limit":100,"remaining":74}}'), '26/100/74');
        assertEqual(counts('{"usage":{"limit":100,"used":130}}'), '130/100/0');
    });

    it('zero counts are valid', () => {
        assertEqual(parseUsage('{"usage":{"limit":"100","used":"0","remaining":"100"}}').weekly.utilizationPct, 0);
    });

    it('accepts reset + duration aliases (resetAt / reset_at, 5 HOUR)', () => {
        const s = parseUsage(JSON.stringify({
            usage: {limit: 100, used: 20, resetAt: '2026-02-11T17:32:50Z'},
            limits: [{window: {duration: 5, time_unit: 'TIME_UNIT_HOUR'}, detail: {limit: 100, remaining: 75, reset_at: '2026-02-07T12:32:50Z'}}],
        }));
        assertEqual(s.weekly.utilizationPct, 20);
        assertEqual(s.window.utilizationPct, 25);
        assertEqual(s.weekly.resetsAt instanceof Date, true);
        assertEqual(s.window.resetsAt instanceof Date, true);
    });

    it('selects the first 300-min window that has a detail block', () => {
        const s = parseUsage(JSON.stringify({
            usage: {limit: '100', used: '10', remaining: '90'},
            limits: [
                {window: {duration: 300, timeUnit: 'TIME_UNIT_MINUTE'}},
                {window: {duration: 300, timeUnit: 'TIME_UNIT_MINUTE'}, detail: {limit: '100', used: '25', remaining: '75'}},
            ],
        }));
        assertEqual(s.window.utilizationPct, 25);
    });

    it('empty limits → no window (no error)', () =>
        assertEqual(parseUsage('{"usage":{"limit":"100","used":"26","remaining":"74"},"limits":[]}').window, null));

    it('a recognized 5h window with a zero limit is no window', () =>
        assertEqual(parseUsage(JSON.stringify({
            usage: {limit: 100, used: 26},
            limits: [{window: {duration: 300, timeUnit: 'TIME_UNIT_MINUTE'}, detail: {limit: 0, used: 0}}],
        })).window, null));

    it('null limits → no window (no error)', () =>
        assertEqual(parseUsage('{"usage":{"limit":"100","used":"26","remaining":"74"},"limits":null}').window, null));

    it('a non-empty limits with an unrecognized window → schema drift', () => {
        assertThrows(() => parseUsage(JSON.stringify({
            usage: {limit: '100', used: '26', remaining: '74'},
            limits: [{window: {duration: 60, timeUnit: 'TIME_UNIT_MINUTE'}, detail: {limit: '100', used: '1', remaining: '99'}}],
        })));
    });

    it('missing both usage and usages.limit_month_total → schema drift', () => {
        assertThrows(() => parseUsage('{"user":{}}'));
        assertThrows(() => parseUsage('{"usages":{"limit_5h":{"used_ratio":0.1}}}'));
    });

    it('parses the newer usages shape: monthly ratio, no weekly', () => {
        const s = parseUsage(MONTHLY);
        assertEqual(s.plan, 'Intermediate');
        assertEqual(s.weekly, null);
        assertEqual(s.monthly.utilizationPct, 43);
        assertEqual(s.monthly.resetsAt.toISOString(), '2026-10-15T00:00:00.000Z');
        assertEqual(s.monthly.windowMs, null, 'the pool resets from the order date: no pace');
        assertEqual(s.window.utilizationPct, 15);
    });

    it('accepts the reset aliases on limit_month_total', () => {
        for (const key of ['resetTime', 'resetAt', 'reset_at']) {
            const s = parseUsage(JSON.stringify({usages: {limit_month_total: {used_ratio: 0, [key]: '2026-10-15T00:00:00Z'}}}));
            assertEqual(s.monthly.resetsAt instanceof Date, true);
        }
    });

    it('the legacy usage block wins over a usages map beside it', () => {
        const s = parseUsage(JSON.stringify({
            usage: {limit: 100, used: 10, remaining: 90},
            usages: {limit_month_total: {used_ratio: 0.9}},
        }));
        assertEqual(s.weekly.utilizationPct, 10);
        assertEqual(s.monthly, null);
    });

    it('used_ratio missing, non-finite or outside [0, 1] → schema drift', () => {
        for (const ratio of [undefined, null, '0.5', 1.2, -0.1]) {
            assertThrows(() => parseUsage(JSON.stringify({usages: {limit_month_total: {used_ratio: ratio}}})));
        }
        assertEqual(parseUsage('{"usages":{"limit_month_total":{"used_ratio":1}}}').monthly.utilizationPct, 100);
    });

    it('both used and remaining missing → schema drift', () => {
        let threw = false;
        try {
            parseUsage('{"usage":{"limit":"100"}}');
        } catch (e) {
            threw = e instanceof SchemaError && e.message.includes('both');
        }
        assertEqual(threw, true);
    });

    it('malformed numeric string → schema drift', () =>
        assertThrows(() => parseUsage('{"usage":{"limit":"100","used":"garbage"}}')));

    it('negative JSON number → schema drift', () =>
        assertThrows(() => parseUsage('{"usage":{"limit":100,"used":-1}}')));

    it('non-object top level throws', () => {
        assertThrows(() => parseUsage('[]'));
        assertThrows(() => parseUsage('not json'));
    });
});

describe('plan label', () => {
    it('humanizes the membership enum without inventing a tier', () => {
        assertEqual(humanizeLevel('LEVEL_INTERMEDIATE'), 'Intermediate');
        assertEqual(humanizeLevel('LEVEL_SUPER_ADVANCED'), 'Super Advanced');
        assertEqual(humanizeLevel('  basic  '), 'Basic');
        assertEqual(humanizeLevel('LEVEL_'), 'LEVEL_');
    });

    it('reads only user_level_name from /me, verbatim', () => {
        const me = JSON.stringify({email: 'someone@example.com', nickname: 'n', user_level: 25, user_level_name: 'Allegretto'});
        assertEqual(planLabelFromMe(me), 'Allegretto');
        assertEqual(planLabelFromMe(new TextEncoder().encode(me)), 'Allegretto');
        assertEqual(planLabelFromMe('{"user_level_name":"  "}'), null);
        assertEqual(planLabelFromMe('{}'), null);
        assertEqual(planLabelFromMe('not json'), null);
    });

    it('the plan survives the cache round-trip', () => {
        const snap = parseUsage(MONTHLY);
        snap.plan = 'Allegretto';
        const back = codec.decode(codec.encode(snap));
        assertEqual(back.plan, 'Allegretto');
        assertEqual(back.monthly.resetsAt instanceof Date, true);
        assertEqual(back.monthly.utilizationPct, 43);
    });

    it('a raw /usages body in the cache is treated as corrupt', () =>
        assertThrows(() => codec.decode(MONTHLY)));

    it('a cache of the count-based shape is refused', () => {
        assertEqual(CACHE_VERSION, 4);
        assertThrows(() => codec.decode(JSON.stringify({cacheVersion: 1, snapshot: {plan: null, weekly: null, monthly: null,
            window: {limit: 0, used: 0, remaining: 0, resetAt: null}}})));
    });
});

describe('pct', () => {
    it('rounds to nearest', () => assertEqual(pct(1, 3), 33));
    it('saturates at 100 when used exceeds limit', () => assertEqual(pct(150, 100), 100));
    it('zero limit → 0', () => assertEqual(pct(5, 0), 0));
});

describe('kimiSeverity / peakUsage', () => {
    it('picks the worse of weekly / window', () => {
        const s = parseUsage(JSON.stringify({
            usage: {limit: 100, used: 10, remaining: 90},
            limits: [{window: {duration: 300, timeUnit: 'MINUTE'}, detail: {limit: 100, used: 95, remaining: 5}}],
        }));
        assertEqual(kimiAdapter.severity(s), Severity.CRITICAL); // window 95
        const p = peakUsage(s);
        assertEqual(p.percent, 95);
        assertEqual(p.resetsAt, s.window.resetsAt);
    });

    it('weekly wins when higher', () => {
        const s = parseUsage('{"usage":{"limit":100,"used":80,"remaining":20}}');
        assertEqual(peakUsage(s).percent, 80);
        assertEqual(kimiAdapter.severity(s), Severity.HIGH);
    });
});

describe('peakUsage: monthly shape', () => {
    it('the monthly pool alone can drive severity', () => {
        const s = parseUsage('{"usages":{"limit_month_total":{"used_ratio":0.95}}}');
        assertEqual(peakUsage(s).percent, 95);
        assertEqual(kimiAdapter.severity(s), Severity.CRITICAL);
    });

    it('the 5h window wins when higher than the monthly pool', () => {
        const p = peakUsage(parseUsage(MONTHLY));
        assertEqual(p.percent, 43);
    });
});

describe('placeholders', () => {
    const now = new Date('2026-06-05T00:00:00Z');

    it('newer shape: weekly placeholders are empty, monthly ones resolve', () => {
        const m = placeholders(parseUsage(MONTHLY), renderCtx({now}));
        assertEqual(m.get('kimi_weekly_pct'), '');
        assertEqual(m.get('kimi_weekly_reset'), '');
        assertEqual(m.get('weekly_pct'), '');
        assertEqual(m.get('weekly_reset'), '');
        assertEqual(m.get('kimi_monthly_pct'), '43');
        assertEqual(m.get('kimi_monthly_reset') !== '', true);
        assertEqual(m.get('kimi_window_pct'), '15');
    });

    it('maps window→session_* and weekly→weekly_*', () => {
        const s = parseUsage(JSON.stringify({
            user: {membership: {level: 'LEVEL_PRO'}},
            usage: {limit: 100, used: 42, remaining: 58},
            limits: [{window: {duration: 300, timeUnit: 'MINUTE'}, detail: {limit: 100, used: 12, remaining: 88}}],
        }));
        const m = placeholders(s, renderCtx({now}));
        assertEqual(substitute('{session_pct}% w{weekly_pct}%', m), '12% w42%');
        assertEqual(m.get('kimi_window_pct'), '12');
        assertEqual(m.get('kimi_weekly_pct'), '42');
        assertEqual(m.get('kimi_plan'), 'Pro');
        assertEqual(m.get('kimi_monthly_pct'), '');
        assertEqual(m.get('kimi_monthly_reset'), '');
    });

    const NO_WINDOW_KEYS = ['session_pct', 'session_reset', 'session_elapsed', 'kimi_window_pct', 'kimi_window_reset'];
    const legacyNoWindow = (limits) => JSON.stringify({usage: {limit: 100, used: 26, remaining: 74}, ...limits});
    const monthlyNoWindow = (limits) => JSON.stringify({usages: {limit_month_total: {used_ratio: 0.3}}, ...limits});

    for (const [shape, body] of [['legacy', legacyNoWindow], ['monthly', monthlyNoWindow]]) {
        for (const [what, limits] of [['absent', {}], ['null', {limits: null}], ['empty', {limits: []}]]) {
            it(`${shape} shape, ${what} limits: every 5h placeholder is empty`, () => {
                const m = placeholders(parseUsage(body(limits)), renderCtx({now}));
                for (const key of NO_WINDOW_KEYS)
                    assertEqual(m.get(key), '', key);
            });
        }
    }

    it('without a 5h window the default format renders no invented 0%', () => {
        const m = placeholders(parseUsage('{"usage":{"limit":100,"used":0,"remaining":100}}'), renderCtx({now}));
        assertEqual(substitute('{session_pct}% · {session_reset}', m), '% · ');
        assertEqual(m.get('weekly_pct'), '0');
        assertEqual(m.get('plan'), '');
    });

    it('a real 5h window keeps its placeholders', () => {
        const m = placeholders(parseUsage(STRING_NUMS), renderCtx({now}));
        assertEqual(m.get('session_pct'), '15');
        assertEqual(m.get('kimi_window_reset') !== '', true);
        assertEqual(m.get('session_elapsed') !== '', true);
    });
});

describe('fakeSnapshot', () => {
    it('sets weekly + window to the clamped percentage', () => {
        const s = fakeSnapshot(23);
        assertEqual(s.weekly.utilizationPct, 23);
        assertEqual(s.window.utilizationPct, 23);
        assertEqual(peakUsage(s).percent, 23);
        assertEqual(s.weekly.resetsAt instanceof Date, true);
        assertEqual(WEEKLY_MS > WINDOW_MS, true);
    });
});

describe('fakeSnapshot: per-kind percentages', () => {
    it('the 5h window follows session, weekly its own kind', () => {
        const s = fakeSnapshot({base: 0, session: 85, weekly: 15});
        assertEqual(s.window.utilizationPct, 85);
        assertEqual(s.weekly.utilizationPct, 15);
        assertEqual(s.monthly, null);
        assertEqual(peakUsage(s).percent, 85);
    });
});

const PACE_NOW = new Date('2026-06-05T12:00:00Z');
const halfway = windowMs => new Date(PACE_NOW.getTime() + windowMs / 2);

describe('placeholders: counts', () => {
    const COUNTS = ['used', 'limit', 'remaining'];
    const read = (snapshot, key) => {
        const m = placeholders(snapshot, renderCtx({now: PACE_NOW}));
        return COUNTS.map(c => m.get(`kimi_${key}_${c}`)).join('/');
    };

    it('the 5h and weekly windows state their counts, zero included', () => {
        assertEqual(read(parseUsage(STRING_NUMS), 'window'), '15/100/85');
        assertEqual(read(parseUsage(STRING_NUMS), 'weekly'), '26/100/74');
        assertEqual(read(parseUsage('{"usage":{"limit":100,"used":0}}'), 'weekly'), '0/100/100');
        assertEqual(read(fakeSnapshot(40), 'window'), '40/100/60');
    });

    it('a window the account lacks leaves them empty', () => {
        assertEqual(read(parseUsage(MONTHLY), 'weekly'), '//');
        assertEqual(read(parseUsage('{"usage":{"limit":100,"used":26}}'), 'window'), '//');
    });
});

describe('placeholders: elapsed aliases', () => {
    const block = windowMs => ({utilizationPct: 30, resetsAt: halfway(windowMs), windowMs});

    it('session_elapsed follows the 5h window, weekly_elapsed the weekly one', () => {
        const m = placeholders({plan: 'Moderato', window: block(WINDOW_MS), weekly: block(WEEKLY_MS), monthly: null}, renderCtx({now: PACE_NOW}));
        assertEqual(m.get('session_elapsed'), '50');
        assertEqual(m.get('weekly_elapsed'), '50');
    });

    it('no weekly block → empty weekly_elapsed', () => {
        const m = placeholders({plan: 'Moderato', window: block(WINDOW_MS), weekly: null, monthly: null}, renderCtx({now: PACE_NOW}));
        assertEqual(m.get('weekly_elapsed'), '');
    });
});

describe('notifyRows', () => {
    it('window, weekly and monthly rows', () => {
        const block = {utilizationPct: 98, resetsAt: null, windowMs: WINDOW_MS};
        const rows = notifyRows({plan: 'x', window: block, weekly: block, monthly: {utilizationPct: 5, resetsAt: null, windowMs: null}}, renderCtx());
        assertEqual(rows.map(r => r.key).join(','), 'window,weekly,monthly');
        assertEqual(rows[0].percent, 98);
    });

    it('an absent window is skipped', () => {
        const rows = notifyRows({plan: 'x', window: null, weekly: null, monthly: null}, renderCtx());
        assertEqual(rows.length, 0);
    });
});

describe('peakUsage: no 5h window', () => {
    it('only the windows the account reports compete', () => {
        const peak = peakUsage(parseUsage(JSON.stringify({usages: {limit_month_total: {used_ratio: 0.3, reset_time: '2026-10-15T00:00:00Z'}}})));
        assertEqual(peak.percent, 30);
        assertEqual(peak.resetsAt instanceof Date, true);
    });

    it('a zero weekly does not lose to an absent window', () => {
        const peak = peakUsage(parseUsage('{"usage":{"limit":100,"used":0,"remaining":100,"resetTime":"2026-02-11T17:32:50Z"}}'));
        assertEqual(peak.percent, 0);
        assertEqual(peak.resetsAt instanceof Date, true, 'the weekly reset, not the empty window one');
    });
});

describe('placeholders: pace', () => {
    // 2h into the 5h window with 80% used: far ahead of pace.
    const now = new Date('2026-06-05T12:00:00Z');
    const reset = new Date(now.getTime() + 3 * 3600 * 1000).toISOString();
    const weeklyReset = new Date(now.getTime() + 6 * 86400 * 1000).toISOString();
    const body = JSON.stringify({
        usage: {limit: 100, used: 1, remaining: 99, resetTime: weeklyReset},
        limits: [{window: {duration: 300, timeUnit: 'MINUTE'}, detail: {limit: 100, used: 80, remaining: 20, resetTime: reset}}],
    });

    it('session_pace follows the 5h window', () => assertEqual(placeholders(parseUsage(body), renderCtx({now})).get('session_pace'), '↑'));
    it('weekly_pace follows the weekly block', () => assertEqual(placeholders(parseUsage(body), renderCtx({now})).get('weekly_pace'), '↓'));
    it('no 5h window → empty session_pace', () =>
        assertEqual(placeholders(parseUsage(JSON.stringify({usage: {limit: 100, used: 1, remaining: 99}})), renderCtx({now})).get('session_pace'), ''));
    it('the monthly shape has no weekly pace', () =>
        assertEqual(placeholders(parseUsage(MONTHLY), renderCtx({now})).get('weekly_pace'), ''));

    it('the 5h and weekly windows carry their own elapsed and pace tokens', () => {
        const m = placeholders(parseUsage(body), renderCtx({now}));
        assertEqual(m.get('kimi_window_elapsed'), '40');
        assertEqual(m.get('kimi_window_pace'), '↑');
        assertEqual(m.get('kimi_window_pace_indicator'), '↑');
        assertEqual(m.get('kimi_weekly_elapsed'), '14');
        assertEqual(m.get('kimi_weekly_pace'), '↓');
        assertEqual(m.get('kimi_weekly_pace_indicator'), '↓');
    });
    it('an absent window leaves them empty', () => {
        const m = placeholders(parseUsage(JSON.stringify({usage: {limit: 100, used: 1, remaining: 99}})), renderCtx({now}));
        for (const key of ['kimi_window_elapsed', 'kimi_window_pace', 'kimi_window_pace_indicator'])
            assertEqual(m.get(key), '', key);
    });
    it('the monthly pool has no pace tokens', () => {
        const m = placeholders(parseUsage(MONTHLY), renderCtx({now}));
        assertEqual(m.has('kimi_monthly_pct'), true);
        for (const key of ['kimi_monthly_elapsed', 'kimi_monthly_pace', 'kimi_monthly_pace_indicator'])
            assertEqual(m.has(key), false, key);
    });
});

system.exit(summary());
