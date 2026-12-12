import system from 'system';

import {
    footerRow, groupHeading, groupedUsage, resetCreditRows, ICON_FOOTER, windowRow, pacedWindowRow, ICON_SESSION,
    ICON_WEEKLY, closingRows, noWindowsRow, renderCtx,
} from '../../../lib/vendors/section-common.js';
import {httpErrorRow} from '../../../lib/vendors/error-text.js';
import {paceFields} from '../../../lib/vendors/pace-text.js';
import {localTimeHm} from '../../../lib/format.js';
import {calc} from '../../../lib/pacing.js';
import {localDateHm, format as formatCountdown, formatWithClock} from '../../../lib/countdown.js';
import {defaultTheme} from '../../../lib/theme.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';

const theme = {red: '#red', orange: '#orange'};
const bracket = s => `[${s}]`;

describe('footerRow', () => {
    const fetchedAt = new Date(2026, 0, 1, 9, 5);

    it('uses the served fetch instant, not now', () => {
        const row = footerRow({fetchedAt});
        assertEqual(row.kind, 'footer');
        assertEqual(row.icon, ICON_FOOTER);
        assertEqual(row.updated, localTimeHm(fetchedAt));
        assertEqual(row.text, `Updated ${localTimeHm(fetchedAt)}`);
    });

    it('falls back to - when fetchedAt is absent', () => {
        const row = footerRow({fetchedAt: null});
        assertEqual(row.updated, '-');
        assertEqual(row.text, 'Updated -');
    });
});

describe('groupHeading', () => {
    it('builds a group-heading row carrying its label', () => {
        assertDeepEqual(groupHeading('Session'), {kind: 'group-heading', label: 'Session'});
    });
});

describe('groupedUsage', () => {
    const palette = {red: '#red', orange: '#orange', yellow: '#yellow', green: '#green', fg: '#fg', dim: '#dim', barEmpty: '#empty'};

    it('builds a grouped row with the value, detail and track color', () => {
        const row = groupedUsage({
            group: 'Weekly',
            label: 'gpt-oss:120b',
            percent: 42,
            valueText: '42%',
            detail: '1.2M tokens',
            severity: null,
        }, palette);
        assertEqual(row.kind, 'grouped');
        assertEqual(row.label, 'gpt-oss:120b');
        assertEqual(row.pct, 42);
        assertEqual(row.valueText, '42%');
        assertEqual(row.detail, '1.2M tokens');
        assertEqual(row.trackColor, '#empty');
    });

    it('a null severity paints the fill muted', () => {
        const row = groupedUsage({label: 'm', percent: 95, valueText: '95%', severity: null}, palette);
        assertEqual(row.severity, null);
        assertEqual(row.color, '#dim');
    });

    it('a severity paints the fill in its color', () => {
        const row = groupedUsage({label: 'ctx', percent: 80, valueText: '80%', severity: 'high'}, palette);
        assertEqual(row.color, '#orange');
    });

    it('detail defaults to null', () => {
        assertEqual(groupedUsage({label: 'm', percent: 1, valueText: '1%'}, palette).detail, null);
    });

    it('the key is stable for the same group + label', () => {
        const a = groupedUsage({group: 'Session', label: 'm', percent: 1, valueText: '1%'}, palette);
        const b = groupedUsage({group: 'Session', label: 'm', percent: 99, valueText: '99%'}, palette);
        assertEqual(a.key, b.key);
    });

    it('the same label under another group gets another key', () => {
        const a = groupedUsage({group: 'Session', label: 'm', percent: 1, valueText: '1%'}, palette);
        const b = groupedUsage({group: 'Weekly', label: 'm', percent: 1, valueText: '1%'}, palette);
        assertEqual(a.key === b.key, false);
    });

    it('the key does not collide when a separator character moves between group and label', () => {
        const a = groupedUsage({group: 'a/b', label: 'c', percent: 1, valueText: '1%'}, palette);
        const b = groupedUsage({group: 'a', label: 'b/c', percent: 1, valueText: '1%'}, palette);
        assertEqual(a.key === b.key, false);
    });
});

describe('resetCreditRows', () => {
    const NOW = new Date('2026-06-05T12:00:00Z');
    const later = new Date(NOW.getTime() + 3 * 86400 * 1000);
    const sooner = new Date(NOW.getTime() + 3600 * 1000);
    const past = new Date(NOW.getTime() - 3600 * 1000);

    it('no credits → no rows', () => {
        assertDeepEqual(resetCreditRows([], NOW), []);
        assertDeepEqual(resetCreditRows(null, NOW), []);
    });

    it('a Resets heading, then one line per credit, soonest first, undated first', () => {
        const rows = resetCreditRows([
            {title: 'B', expiresAt: later},
            {title: 'A', expiresAt: sooner},
            {title: 'C', expiresAt: null},
        ], NOW);
        assertDeepEqual(rows[0], {kind: 'group-heading', label: 'Resets'});
        assertDeepEqual(rows[1], {kind: 'text', text: 'C', subtitle: 'No expiry reported'});
        assertDeepEqual(rows[2], {kind: 'text', text: 'A', subtitle: `Expires ${localDateHm(sooner)} (${formatCountdown(sooner, NOW)})`});
        assertDeepEqual(rows[3], {kind: 'text', text: 'B', subtitle: `Expires ${localDateHm(later)} (${formatCountdown(later, NOW)})`});
    });

    it('a lapsed credit reads "Expired <date>"', () => {
        assertEqual(resetCreditRows([{title: 'A', expiresAt: past}], NOW)[1].subtitle, `Expired ${localDateHm(past)}`);
    });

    it('without a title: the fallback title, or the expiry alone', () => {
        assertDeepEqual(resetCreditRows([{title: null, expiresAt: null}], NOW, undefined, 'Reset credit')[1],
            {kind: 'text', text: 'Reset credit', subtitle: 'No expiry reported'});
        assertDeepEqual(resetCreditRows([{title: null, expiresAt: null}], NOW)[1], {kind: 'text', text: 'No expiry reported'});
    });

    it('does not reorder the caller array', () => {
        const credits = [{title: 'B', expiresAt: later}, {title: 'A', expiresAt: sooner}];
        resetCreditRows(credits, NOW);
        assertEqual(credits[0].title, 'B');
    });

    it('translates through the injected translator', () => {
        const rows = resetCreditRows([{title: 'A', expiresAt: null}], NOW, bracket);
        assertEqual(rows[0].label, '[Resets]');
        assertEqual(rows[1].subtitle, '[no expiry reported]');
    });
});

describe('windowRow', () => {
    const t = defaultTheme();
    const now = new Date(Date.UTC(2026, 4, 1, 12));
    const resetsAt = new Date(now.getTime() + 3 * 3600 * 1000);
    const pace = calc({usagePct: 60, reset: resetsAt, now, windowMs: 5 * 3600 * 1000});

    it('builds a window row from its parts, in the row field order', () => {
        const r = windowRow({icon: 'alarm', title: 'Session', pct: 60, resetsAt, pace, now, theme: t, _: bracket});
        assertDeepEqual(r, {
            kind: 'window',
            icon: 'alarm',
            title: 'Session',
            pct: 60,
            usedText: '[60% used]',
            reset: formatCountdown(resetsAt, now, bracket),
            subtitle: formatWithClock(resetsAt, now, bracket),
            ...paceFields(60, pace, t, bracket),
        });
    });
    it('without a pace it is a plain severity bar', () => {
        const r = windowRow({icon: 'x', title: 'Sonnet', pct: 10, resetsAt, pace: null, now, theme: t});
        assertDeepEqual(r, {...r, ...paceFields(10, null, t)});
        assertEqual('elapsedPct' in r, false);
    });
    it('can drop the footnote', () => {
        const r = windowRow({icon: 'x', title: 'W', pct: 60, resetsAt, pace, now, theme: t, footnote: false});
        assertEqual('paceFootnote' in r, false);
        assertEqual(r.elapsedPct, pace.elapsedPct);
    });
    it('a subtitle replaces the reset clock', () => {
        assertEqual(windowRow({icon: 'x', title: 'W', pct: 1, resetsAt, pace: null, now, theme: t, subtitle: 'mine'}).subtitle, 'mine');
    });
});

describe('renderCtx', () => {
    it('fills every field a caller leaves out, the theme included', () => {
        const now = new Date('2026-06-05T12:00:00Z');
        const ctx = renderCtx({now});
        assertEqual(ctx.now, now);
        assertDeepEqual(ctx.theme, defaultTheme());
        assertEqual(ctx._('x'), 'x');
        assertEqual(ctx.ngettext('a', 'b', 1), 'a');
        assertEqual(closingRows({lastError: {code: 'http', status: 500, message: 'x'}}, renderCtx()).length, 2);
    });
});

describe('closingRows', () => {
    const meta = {fetchedAt: new Date(2026, 0, 1, 9, 5), lastError: null};
    it('is just the footer without an error', () => {
        assertDeepEqual(closingRows(meta, {theme, _: bracket}), [footerRow(meta, bracket)]);
    });
    it('puts the HTTP error above the footer', () => {
        const m = {...meta, lastError: {code: 'http', status: 503, message: 'down'}};
        assertDeepEqual(closingRows(m, {theme, _: bracket}), [httpErrorRow(m, theme, bracket), footerRow(m, bracket)]);
    });
});

describe('noWindowsRow', () => {
    it('is a dim text row, translated', () => {
        assertDeepEqual(noWindowsRow(bracket), {kind: 'text', text: '[no usage windows reported]', tone: 'dim'});
    });
});

describe('pacedWindowRow', () => {
    const t = defaultTheme();
    const now = new Date(Date.UTC(2026, 4, 1, 12));
    const resetsAt = new Date(now.getTime() + 3 * 3600 * 1000);
    const windowMs = 5 * 3600 * 1000;

    it('paces the window against its length', () => {
        const r = pacedWindowRow({icon: ICON_SESSION, title: 'S', pct: 60, resetsAt, windowMs, now, theme: t});
        const pace = calc({usagePct: 60, reset: resetsAt, now, windowMs});
        assertDeepEqual(r, windowRow({icon: ICON_SESSION, title: 'S', pct: 60, resetsAt, pace, now, theme: t}));
    });
    it('a null window length is no pace', () => {
        const r = pacedWindowRow({icon: ICON_WEEKLY, title: 'M', pct: 10, resetsAt, windowMs: null, now, theme: t});
        assertDeepEqual(r, windowRow({icon: ICON_WEEKLY, title: 'M', pct: 10, resetsAt, pace: null, now, theme: t}));
    });
    it('passes the row options through', () => {
        const r = pacedWindowRow({icon: 'x', title: 'W', pct: 60, resetsAt, windowMs, now, theme: t, footnote: false});
        assertEqual('paceAlert' in r, false);
    });
    it('a window object stands for its three figures', () => {
        const win = {utilizationPct: 60, resetsAt, windowMs};
        assertDeepEqual(pacedWindowRow({icon: 'x', title: 'W', win, now, theme: t}),
            pacedWindowRow({icon: 'x', title: 'W', pct: 60, resetsAt, windowMs, now, theme: t}));
    });
});

system.exit(summary());
