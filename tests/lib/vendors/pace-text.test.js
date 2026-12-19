import system from 'system';

import {paceAlert, paceFootnote, paceFields} from '../../../lib/vendors/pace-text.js';
import {calc} from '../../../lib/pacing.js';
import {format as formatCountdown} from '../../../lib/countdown.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';

const bracket = s => `[${s}]`;

describe('paceFootnote', () => {
    const pace = (state, delta = 0, elapsedPct = 42) => ({state, delta, elapsedPct});

    it('on track', () => assertEqual(paceFootnote(pace('ok', 0)), '42% elapsed · on track'));
    it('ahead', () => assertEqual(paceFootnote(pace('ok', 3)), '42% elapsed · 3pts ahead'));
    it('under', () => assertEqual(paceFootnote(pace('ok', -7)), '42% elapsed · 7pts under'));
    it('estimating', () => assertEqual(paceFootnote(pace('estimating', -7)), 'Estimating…'));
    it('limit → empty, the alert says it', () => assertEqual(paceFootnote(pace('limit', 58)), ''));
    it('neutral → empty', () => assertEqual(paceFootnote(pace('neutral')), ''));

    it('translates through the injected translator', () => {
        assertEqual(paceFootnote(pace('ok', 3), bracket), '[42% elapsed · [3pts ahead]]');
        assertEqual(paceFootnote(pace('estimating'), bracket), '[Estimating…]');
    });

    it('adds the projection once a tenth of the window has passed', () => {
        assertEqual(paceFootnote({...pace('ok', 3), projectedPct: 79.4}), '42% elapsed · 3pts ahead · on pace for 79%');
        assertEqual(paceFootnote({...pace('ok', 18), projectedPct: 119.6}), '42% elapsed · 18pts ahead · on pace for 120%');
        assertEqual(paceFootnote({...pace('ok', 3, 10), projectedPct: 79}), '10% elapsed · 3pts ahead · on pace for 79%');
        assertEqual(paceFootnote({...pace('ok', 3, 9), projectedPct: 79}), '9% elapsed · 3pts ahead');
    });

    it('no usage, a null projection or a non-ok state has no projection', () => {
        assertEqual(paceFootnote({...pace('ok', -42), projectedPct: 0}), '42% elapsed · 42pts under');
        assertEqual(paceFootnote({...pace('ok', 3), projectedPct: null}), '42% elapsed · 3pts ahead');
        assertEqual(paceFootnote({...pace('estimating'), projectedPct: 79}), 'Estimating…');
        assertEqual(paceFootnote({...pace('limit'), projectedPct: 120}), '');
    });

    it('caps the projection at 999%', () =>
        assertEqual(paceFootnote({...pace('ok', 30, 10), projectedPct: 4000}), '10% elapsed · 30pts ahead · on pace for 999%'));

    it('translates the projection', () =>
        assertEqual(paceFootnote({...pace('ok', 3), projectedPct: 79}, bracket), '[42% elapsed · [3pts ahead] · on pace for 79%]'));

    it('keeps the elapsed line whatever the verdict', () => {
        for (const verdict of ['calm', 'over', 'critical', null])
            assertEqual(paceFootnote({...pace('ok', 18), verdict}), '42% elapsed · 18pts ahead');
    });
});

describe('paceAlert', () => {
    const NOW = new Date('2026-06-05T12:00:00Z');
    const runsOutAt = new Date(NOW.getTime() + 64 * 60 * 1000);
    const verdict = (v, extra = {}) =>
        ({state: 'ok', delta: 18, elapsedPct: 42, verdict: v, projectedPct: 119.6, runsOutAt: null, now: NOW, ...extra});

    it('calm has no alert', () => assertEqual(paceAlert(verdict('calm')), ''));

    it('no verdict has no alert', () => assertEqual(paceAlert(verdict(null)), ''));

    it('over says by how much', () => assertEqual(paceAlert(verdict('over')), '~20% over pace'));

    it('critical says when the limit hits', () =>
        assertEqual(paceAlert(verdict('critical', {runsOutAt})), `Limit in ${formatCountdown(runsOutAt, NOW)}`));

    it('critical without a run-out instant falls back to over pace', () =>
        assertEqual(paceAlert(verdict('critical')), '~20% over pace'));

    it('estimating, limit and neutral ignore the verdict', () => {
        assertEqual(paceAlert({...verdict('critical', {runsOutAt}), state: 'estimating'}), '');
        assertEqual(paceAlert({...verdict('critical', {runsOutAt}), state: 'limit'}), 'Limit reached');
        assertEqual(paceAlert({...verdict('critical', {runsOutAt}), state: 'neutral'}), '');
    });

    it('translates through the injected translator', () => {
        assertEqual(paceAlert(verdict('over'), bracket), '[~20% over pace]');
        assertEqual(paceAlert(verdict('critical', {runsOutAt}), bracket).startsWith('[Limit in '), true);
        assertEqual(paceAlert({state: 'limit'}, bracket), '[Limit reached]');
    });
});

describe('paceFields', () => {
    const palette = {green: '#g', yellow: '#y', orange: '#o', red: '#r', fg: '#fg'};
    const pace = (state, extra = {}) => ({state, elapsedPct: 40, delta: -10, ratioPace: 'under', ...extra});

    it('no pace → colour only', () => {
        assertDeepEqual(paceFields(30, null, palette), {color: '#g', paceGlyph: ''});
    });

    it('a reset already past → no glyph, marker, alert or footnote', () => {
        const now = new Date(2026, 4, 23, 12, 0, 0);
        const stale = calc({usagePct: 23, reset: new Date(now.getTime() - 10 * 60 * 1000), now, windowMs: 5 * 3600 * 1000});
        assertDeepEqual(paceFields(23, stale, palette), {color: '#g', paceGlyph: '', paceAlert: '', paceFootnote: ''});
    });

    it('ok → glyph, marker and footnote; a calm row has no tail colour', () => {
        const f = paceFields(30, pace('ok', {verdict: 'calm'}), palette);
        assertEqual(f.paceGlyph, '↓');
        assertEqual(f.elapsedPct, 40);
        assertEqual('paceColor' in f, false);
        assertEqual(f.paceFootnote, '40% elapsed · 10pts under');
        assertEqual(f.paceAlert, '');
    });

    it('ok → the tail colour follows the verdict', () => {
        assertEqual(paceFields(30, pace('ok', {verdict: 'over'}), palette).paceColor, '#o');
        assertEqual(paceFields(30, pace('ok', {verdict: 'critical'}), palette).paceColor, '#r');
    });

    it('estimating keeps the marker but drops the glyph and the tail', () => {
        const f = paceFields(30, pace('estimating', {delta: 20, verdict: null}), palette);
        assertEqual(f.paceGlyph, '');
        assertEqual(f.elapsedPct, 40);
        assertEqual('paceColor' in f, false);
        assertEqual(f.paceFootnote, 'Estimating…');
    });

    it('limit draws no marker and no glyph', () => {
        const f = paceFields(100, pace('limit'), palette);
        assertEqual(f.paceGlyph, '');
        assertEqual('elapsedPct' in f, false);
        assertEqual('paceColor' in f, false);
        assertEqual(f.paceAlert, 'Limit reached');
        assertEqual(f.paceFootnote, '');
    });

    it('neutral draws no marker and an empty footnote', () => {
        const f = paceFields(30, pace('neutral'), palette);
        assertEqual('elapsedPct' in f, false);
        assertEqual(f.paceFootnote, '');
    });

    it('footnote: false leaves the footnote and the alert out', () => {
        const f = paceFields(30, pace('ok'), palette, undefined, {footnote: false});
        assertEqual('paceFootnote' in f, false);
        assertEqual('paceAlert' in f, false);
    });
});

describe('paceAlert: an early burst in a long window', () => {
    it('10% eight hours into a week reads as over pace, never a run-out time', () => {
        const now = new Date('2026-06-01T08:00:00Z');
        const week = 7 * 86400 * 1000;
        const pace = calc({usagePct: 10, reset: new Date(now.getTime() + week - 8 * 3600 * 1000), now, windowMs: week});
        assertEqual(paceAlert(pace), '~110% over pace');
    });
});

system.exit(summary());
