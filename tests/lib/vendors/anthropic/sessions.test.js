import system from 'system';

import {buildSection} from '../../../../lib/vendors/anthropic/section.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';
import {defaultTheme} from '../../../../lib/theme.js';
import {localTimeHms} from '../../../../lib/format.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../../_assert.js';
import {activityText} from '../../../../lib/vendors/anthropic/sessions.js';

const theme = defaultTheme();
const NOW = new Date('2026-06-05T12:00:00Z');
const MIN = 60 * 1000;

function win(utilizationPct, mins) {
    return {utilizationPct, resetsAt: new Date(NOW.getTime() + mins * MIN)};
}

function fullSnapshot() {
    return {
        plan: 'Max 5x',
        session: win(62, 90),
        weekly: win(80, 3 * 24 * 60),
        sonnet: win(30, 2 * 24 * 60),
        extra: {limitCents: 5000, spentCents: 2500},
    };
}

describe('buildSection: Claude Code session activity', () => {
    const scan = {sessions: [], discovered: 0, error: null};
    const build = (activity, sessions = scan) =>
        buildSection(fullSnapshot(), {stale: false, lastError: null, fetchedAt: NOW, sessions, activity}, renderCtx({now: NOW, theme}));
    const afterHeading = model => model.rows[model.rows.findIndex(r => r.kind === 'group-heading') + 1];

    it('names only the counts that are not zero', () => {
        const n = (s, p, k) => (k === 1 ? s : p);
        assertEqual(activityText({working: 2, waiting: 1}, n), '2 working · 1 waiting for you');
        assertEqual(activityText({working: 1, waiting: 0}, n), '1 working');
        assertEqual(activityText({working: 0, waiting: 3}, n), '3 waiting for you');
    });

    it('is the first line under the Sessions heading', () => {
        assertDeepEqual(afterHeading(build({working: 2, waiting: 1})), {kind: 'text', text: '2 working · 1 waiting for you', tone: 'fg'});
    });

    it('is not followed by "no recent sessions"', () =>
        assertEqual(build({working: 1, waiting: 0}).rows.some(r => r.text === 'no recent Claude Code sessions'), false));

    it('idle or unread adds no line', () => {
        for (const activity of [{working: 0, waiting: 0}, null, undefined])
            assertEqual(afterHeading(build(activity)).text, 'no recent Claude Code sessions');
    });

    it('shows before the first context scan lands, and not at all without either', () => {
        const model = build({working: 0, waiting: 1}, null);
        assertEqual(afterHeading(model).text, '1 waiting for you');
        assertEqual(model.rows.some(r => r.text === 'no recent Claude Code sessions'), false);
        assertEqual(build({working: 0, waiting: 0}, null).rows.some(r => r.kind === 'group-heading'), false);
    });
});

describe('buildSection: Claude Code sessions', () => {
    const at = new Date('2026-06-05T11:59:30Z');
    const session = (usage, extra = {}) => ({
        sessionId: 'abcdef1234567890', title: null, project: 'ai-usagebar', model: 'claude-opus-5',
        lastActive: at, usage, ...extra,
    });
    const tokens = (inputTokens, windowTokens) => ({
        state: 'tokens', inputTokens, windowTokens, percent: windowTokens ? Math.floor(inputTokens * 100 / windowTokens) : null,
    });
    const build = scan => buildSection(fullSnapshot(), {stale: false, lastError: null, fetchedAt: NOW, sessions: scan}, renderCtx({now: NOW, theme}));
    const sessionRows = model => model.rows.filter(r => r.kind === 'grouped');
    const fmt = n => new Intl.NumberFormat().format(n);

    it('no scan (option off) → no Sessions heading', () => {
        const model = buildSection(fullSnapshot(), {stale: false, lastError: null, fetchedAt: NOW}, renderCtx({now: NOW, theme}));
        assertEqual(model.rows.some(r => r.kind === 'group-heading'), false);
        assertEqual(model.rows.some(r => r.kind === 'spacer'), false);
    });

    it('a spacer, the heading, then one grouped row per session', () => {
        const model = build({sessions: [session(tokens(50000, 200000))], discovered: 1, error: null});
        const i = model.rows.findIndex(r => r.kind === 'spacer');
        assertEqual(i >= 0, true);
        assertDeepEqual(model.rows[i + 1], {kind: 'group-heading', label: 'Sessions'});
        const [row] = sessionRows(model);
        assertEqual(row.label, 'ai-usagebar · session abcdef12');
        assertEqual(row.valueText, '25%');
        assertEqual(row.pct, 25);
        assertEqual(row.detail, `${fmt(50000)} / ${fmt(200000)} tokens · claude-opus-5 · last active ${localTimeHms(at)}`);
        assertEqual(row.color, theme.green);
    });

    it('a title replaces the session id; 90% is critical; over 100% shows 100%', () => {
        const model = build({sessions: [
            session(tokens(180000, 200000), {title: 'release prep'}),
            session(tokens(300000, 200000)),
        ], discovered: 2, error: null});
        const [a, b] = sessionRows(model);
        assertEqual(a.label, 'ai-usagebar · release prep');
        assertEqual(a.severity, 'critical');
        assertEqual(a.color, theme.red);
        assertEqual(b.valueText, '100%');
        assertEqual(b.pct, 100);
    });

    it('no window configured → raw tokens, no %', () => {
        const [row] = sessionRows(build({sessions: [session(tokens(5000, null))], discovered: 1, error: null}));
        assertEqual(row.valueText, `${fmt(5000)} tokens`);
        assertEqual(row.pct, 0);
        assertEqual(row.detail.startsWith('window size is not configured · claude-opus-5'), true);
    });

    it('compacted and unknown states; a missing model and project', () => {
        const rows = sessionRows(build({sessions: [
            session({state: 'compacted'}),
            session({state: 'unknown'}, {model: null, project: null}),
        ], discovered: 2, error: null}));
        assertEqual(rows[0].valueText, 'compacted');
        assertEqual(rows[0].detail.startsWith('compacted · waiting for the next response'), true);
        assertEqual(rows[1].valueText, 'unknown');
        assertEqual(rows[1].detail.startsWith('context usage unavailable · unknown model'), true);
        assertEqual(rows[1].label.startsWith('unknown project · '), true);
    });

    it('at most 8 rows, then "… and N more sessions"', () => {
        const many = Array.from({length: 8}, (_, i) => session(tokens(i, 100), {sessionId: `id-${i}`}));
        const model = build({sessions: many, discovered: 30, error: null});
        assertEqual(sessionRows(model).length, 8);
        assertEqual(model.rows.some(r => r.text === '… and 22 more sessions'), true);
        const one = build({sessions: many, discovered: 9, error: null});
        assertEqual(one.rows.some(r => r.text === '… and 1 more session'), true);
    });

    it('rows are keyed by session id', () => {
        const rows = sessionRows(build({sessions: [
            session(tokens(1, 100), {sessionId: 'one', title: 'same'}),
            session(tokens(1, 100), {sessionId: 'two', title: 'same'}),
        ], discovered: 2, error: null}));
        assertEqual(rows[0].key === rows[1].key, false);
    });

    it('no sessions or a scan error → a dim line under the heading', () => {
        assertEqual(build({sessions: [], discovered: 0, error: null}).rows.some(r => r.text === 'no recent Claude Code sessions'), true);
        assertEqual(build({sessions: [], discovered: 0, error: 'cannot read /x: nope'}).rows.some(r => r.text === 'cannot read /x: nope'), true);
    });
});

system.exit(summary());
