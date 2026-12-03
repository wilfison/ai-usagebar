import system from 'system';

import {unusedQuota, recentRate, pickWeekly} from '../../lib/unused-quota.js';
import {describe, it, assertEqual, summary} from '../_assert.js';

// Cases from upstream src/recommendation.rs.
const NOW = new Date(1800000000 * 1000);
const H = 3600 * 1000;
const WEEK = 7 * 24 * H;
const at = secs => new Date(NOW.getTime() + secs * 1000);
const weekly = (percent, resetIn = 86400, key = 'weekly') => ({key, label: 'Weekly', percent, resetsAt: at(resetIn), windowMs: WEEK});
const run = (rows, opts = {}) => unusedQuota({rows, now: NOW, percent: 50, hours: 24, ...opts});
// A trend series for the weekly row, reset tomorrow like weekly().
const series = points => ({reset: at(86400).getTime(), points: points.map(([secs, pct]) => ({at: NOW.getTime() + secs * 1000, pct}))});
const trendOf = points => ({series: new Map([['weekly', series(points)]])});

describe('urgency', () => {
    it('needs a real unused quota before a near reset', () => {
        assertEqual(run([weekly(20)]).urgent, true);
        assertEqual(run([weekly(99)]).urgent, false);
        assertEqual(run([weekly(100)]), null);
        assertEqual(run([weekly(20, 86401)]).urgent, false);
    });
    it('short windows are never urgent and do not mask a weekly reset', () => {
        const session = {key: 'session', label: 'Session', percent: 10, resetsAt: at(3600), windowMs: 5 * H};
        assertEqual(run([session]), null);
        const r = run([{...session, percent: 5}, weekly(30)]);
        assertEqual(r.urgent, true);
        assertEqual(r.row.key, 'weekly');
    });
    it('a row without windowMs never takes part', () => {
        assertEqual(run([{...weekly(20), windowMs: undefined}]), null);
    });
    it('the thresholds are configurable', () => {
        // 60% used, resets in 24h: about 37% projected unused at the cycle pace.
        assertEqual(run([weekly(60)], {percent: 50, hours: 24}).urgent, false);
        assertEqual(run([weekly(60)], {percent: 30, hours: 24}).urgent, true);
        assertEqual(run([weekly(60)], {percent: 30, hours: 12}).urgent, false);
        assertEqual(run([weekly(60)], {percent: 30, hours: 168}).urgent, true);
    });
    it('a percent under 5 still needs 5% unused', () => {
        assertEqual(run([weekly(97)], {percent: 1}).urgent, false);
    });
});

describe('projection', () => {
    it('the binding weekly window is the most used one, never more than what is left', () => {
        const r = run([
            {key: 'session', percent: 8, resetsAt: at(3600), windowMs: 5 * H},
            weekly(31, 23 * 3600),
            weekly(4, 23 * 3600, 'fable'),
        ]);
        assertEqual(r.row.key, 'weekly');
        assertEqual(r.unusedPct > 0 && r.unusedPct <= 69, true);
    });
    it('an expired window does not mask the current week', () => {
        const r = run([weekly(100, -60, 'fable'), weekly(31, 23 * 3600)]);
        assertEqual(r.row.key, 'weekly');
    });
    it('a reset at this instant is no forecast', () => {
        assertEqual(run([weekly(100, 0)]), null);
    });
    it('early cycle usage is not extrapolated around the clock', () => {
        const r = run([weekly(2, 7 * 86400 - 7200)]);
        assertEqual(r.unusedPct > 80, true);
    });
    it('an untouched week is a vendor not in use: no alert', () => {
        assertEqual(run([weekly(0, 3600)]), null);
        assertEqual(run([weekly(1, 3600)]).urgent, true);
    });
    it('on a tie the first listed wins', () => {
        assertEqual(pickWeekly([weekly(10, 86400, 'a'), weekly(10, 86400, 'b')], NOW).key, 'a');
    });
    it('without history only the cycle pace counts', () => {
        const a = run([weekly(20)]);
        const b = run([weekly(20)], {trend: {series: new Map()}});
        assertEqual(a.unusedPct, b.unusedPct);
    });
    it('a recent burst shrinks the projected unused share', () => {
        // 0 to 20% over the last three hours.
        const pts = [0, 1, 2, 3, 4, 5].map(i => [-10800 + i * 1800, Math.round(i * 20 / 6)]);
        const calm = run([weekly(20)]);
        const busy = run([weekly(20)], {trend: trendOf(pts)});
        assertEqual(busy.unusedPct < calm.unusedPct, true);
    });
});

describe('recentRate', () => {
    const row = weekly(20);
    it('zero recent usage is measured, not missing', () => {
        const pts = [0, 1, 2, 3, 4, 5].map(i => [-10800 + i * 1800, 20]);
        const r = recentRate(series(pts), row, NOW);
        assertEqual(r.rate, 0);
        assertEqual(r.hours, 3);
    });
    it('a drop, a gap or another window give no rate', () => {
        assertEqual(recentRate(series([[-3600, 30]]), row, NOW), null);
        assertEqual(recentRate(series([[-10800, 0]]), row, NOW), null);
        assertEqual(recentRate({...series([[-3600, 0]]), reset: at(86400 - 604800).getTime()}, row, NOW), null);
    });
    it('a chain shorter than 30 min gives no rate', () => {
        assertEqual(recentRate(series([[-600, 10]]), row, NOW), null);
    });
    it('measures the slope of the chain', () => {
        const r = recentRate(series([[-3600, 10], [-1800, 15]]), row, NOW);
        assertEqual(r.rate, 10);
        assertEqual(r.hours, 1);
    });
});

system.exit(summary());
