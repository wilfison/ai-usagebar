import system from 'system';

import {cardModel, drawnRows, headerSummary, popupRows} from '../../lib/card-model.js';
import {emptyTrend, recordTrend} from '../../lib/trend.js';
import {IncidentSeverity} from '../../lib/incident.js';
import {incidentColor} from '../../lib/incident-view.js';
import {severityColor, severityFor, Severity} from '../../lib/severity.js';
import {defaultTheme} from '../../lib/theme.js';
import {localTimeHm} from '../../lib/format.js';
import {resetClock} from '../../lib/countdown.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

const NOW = new Date('2026-11-25T12:00:00Z');
const RESET = new Date('2026-11-30T12:00:00Z');
const theme = defaultTheme();
const ok = (extra = {}) => ({ok: true, snapshot: {pct: 40}, stale: false, cacheAgeMs: 0, ...extra});
const incident = {severity: IncidentSeverity.MAJOR, title: 'API down', url: 'https://status.example'};

// An adapter whose section is one window row and records what it was given.
function stubAdapter() {
    const calls = [];
    return {
        calls,
        buildSection: (snapshot, meta) => {
            calls.push(meta);
            return {title: 'Pro', rows: [{kind: 'window', title: 'Weekly', pct: snapshot.pct}]};
        },
        placeholders: snapshot => ({pct: String(snapshot.pct)}),
        peakUsage: ({pct}) => ({percent: pct ?? null, resetsAt: pct === undefined ? null : RESET}),
        severity: ({pct}) => severityFor(pct ?? 0),
        notifyRows: snapshot => [{key: 'weekly', label: 'Weekly', percent: snapshot.pct, resetsAt: RESET}],
        errorText: (res, _) => `text:${_(res.message)}`,
        errorPlan: (res, _) => (res.plan ? `plan:${_(res.plan)}` : undefined),
    };
}

const opts = (extra = {}) => ({adapter: stubAdapter(), now: NOW, theme, ...extra});

describe('drawnRows', () => {
    const window = {kind: 'window'};
    const footer = {kind: 'footer', text: 'Updated 14:02'};
    it('the footer only dates an old reading or a failed refresh', () => {
        assertDeepEqual(drawnRows([window, footer]), [window]);
        assertDeepEqual(drawnRows([window, footer], true), [window, footer]);
        const failed = [window, {kind: 'http-error'}, footer];
        assertDeepEqual(drawnRows(failed), failed);
    });
});

describe('cardModel', () => {
    it('no result yet asks for a refresh', () => {
        const view = cardModel(undefined, opts());
        assertDeepEqual(view.message, {kind: 'text', text: 'No data: use "Refresh all"', tone: 'dim'});
        assertEqual(view.model, undefined);
        assertEqual(view.incident, null);
    });

    it('loading is a dim message', () => {
        assertDeepEqual(cardModel({ok: false, kind: 'loading'}, opts()).message, {kind: 'text', text: 'Loading…', tone: 'dim'});
    });

    it('an error is a critical message worded by the adapter, with its plan title when it has one', () => {
        const bracket = s => `[${s}]`;
        const view = cardModel({ok: false, kind: 'error', message: 'boom', plan: 'Max'}, opts({_: bracket}));
        assertEqual(view.plan, 'plan:[Max]');
        assertEqual(view.message.text, 'text:[boom]');
        assertEqual(view.message.color, severityColor(Severity.CRITICAL, theme));
        assertEqual(view.message.icon, 'dialog-warning-symbolic');
        assertEqual(view.message.kind, 'text');
        assertEqual(cardModel({ok: false, kind: 'error', message: 'boom'}, opts()).plan, undefined);
    });

    it('an error that names a login command lets it be copied', () => {
        const message = code => cardModel({ok: false, kind: 'error', code, loginCommand: 'codex login', message: 'x'}, opts()).message;
        for (const code of ['no-access-token', 'token-refresh-failed', 'auth-rejected'])
            assertEqual(message(code).copyText, 'codex login', code);
        assertEqual('copyText' in cardModel({ok: false, kind: 'error', code: 'auth-rejected', message: 'x'}, opts()).message, false);
    });

    it('an error text of free form has a brief: the status, or that it failed', () => {
        const http = cardModel({ok: false, kind: 'error', code: 'http', status: 502, message: 'body'}, opts());
        assertEqual(http.message.text, 'text:body');
        assertEqual(http.message.brief, 'HTTP 502');
        const failed = cardModel({ok: false, kind: 'error', code: 'failed', message: 'no login at /home/me/.x'}, opts());
        assertEqual(failed.message.brief, 'Refresh failed: see the popup');
        const network = cardModel({ok: false, kind: 'error', code: 'network', message: 'x', detail: 'my.host'}, opts());
        assertEqual(network.message.brief, 'Could not reach the server');
        for (const code of ['not-logged-in', 'credentials-unreadable'])
            assertEqual(cardModel({ok: false, kind: 'error', code, credsPath: '/home/u/c'}, opts()).message.brief, 'Refresh failed: see the popup', code);
        assertEqual('brief' in cardModel({ok: false, kind: 'error', code: 'keyring-locked'}, opts()).message, false);
    });

    it('says when the reading is an old one', () => {
        assertEqual(cardModel(ok({stale: true}), opts()).stale, true);
        assertEqual(cardModel(ok(), opts()).stale, false);
        assertEqual(cardModel(undefined, opts()).stale, false);
    });

    it('a result builds the section with its fetch instant and sessions', () => {
        const adapter = stubAdapter();
        const fetchedAt = new Date(NOW.getTime() - 1000);
        const view = cardModel(ok({stale: true}), opts({adapter, fetchedAt, sessions: ['s'], activity: {working: 1, waiting: 0}}));
        assertDeepEqual(view.model.rows, [{kind: 'window', title: 'Weekly', pct: 40}]);
        assertEqual(adapter.calls[0].fetchedAt, fetchedAt);
        assertEqual(adapter.calls[0].stale, true);
        assertDeepEqual(adapter.calls[0].sessions, ['s']);
        assertDeepEqual(adapter.calls[0].activity, {working: 1, waiting: 0});
    });

    it('without a fetch instant the cache age dates it', () => {
        const adapter = stubAdapter();
        cardModel(ok({cacheAgeMs: 5000}), opts({adapter}));
        assertEqual(adapter.calls[0].fetchedAt.getTime(), NOW.getTime() - 5000);
    });

    it('a tooltip-format prepends its text rows', () => {
        const view = cardModel(ok(), opts({tooltipFormat: 'used {pct}%'}));
        assertDeepEqual(view.model.rows[0], {kind: 'text', text: 'used 40%'});
        assertEqual(view.model.rows.length, 2);
    });

    it('a trend is drawn on the window row it matches', () => {
        let trend = emptyTrend();
        for (const [i, pct] of [10, 20, 30].entries())
            trend = recordTrend(trend, [{key: 'weekly', percent: pct, resetsAt: RESET}], new Date(NOW.getTime() + i * 60000));
        assertDeepEqual(cardModel(ok(), opts({trend})).model.rows[0].trend, [10, 20, 30]);
        assertEqual(cardModel(ok(), opts()).model.rows[0].trend, undefined);
    });

    it('an incident colours the card and leads the rows', () => {
        const view = cardModel(ok(), opts({incident}));
        assertEqual(view.incident, incident);
        assertEqual(view.incidentColor, incidentColor(incident.severity, theme));
        assertEqual(view.model.rows[0].text, 'API down');
        assertEqual(cardModel(undefined, opts({incident})).incidentColor, incidentColor(incident.severity, theme));
    });
});

describe('an old reading', () => {
    const ERROR = {kind: 'http-error', status: 'HTTP 503', lines: []};
    const FOOTER = {kind: 'footer', text: 'Updated 14:02'};
    const MIN = 60_000;
    const ago = ms => new Date(NOW.getTime() - ms);
    // A section that closes as the real ones do.
    const view = (res, extra = {}) => {
        const adapter = stubAdapter();
        adapter.buildSection = (_s, {lastError}) => ({title: 'Pro', rows: [{kind: 'window'}, ...lastError ? [ERROR] : [], FOOTER]});
        return cardModel(res, opts({adapter, maxAgeMs: 10 * MIN, fetchedAt: ago(MIN), ...extra}));
    };
    const kinds = v => popupRows(v).map(r => (r === v.notice ? 'notice' : r.kind));

    it('a fresh one has no notice, and the popup no footer', () => {
        const v = view(ok());
        assertEqual(v.aged, false);
        assertEqual(v.notice, null);
        assertDeepEqual(kinds(v), ['window']);
        assertEqual(v.model.rows.at(-1), FOOTER);
    });
    it('after a failed refresh the notice leads, then the reason', () => {
        const v = view(ok({stale: true, lastError: {code: 'http', status: 503}}));
        assertEqual(v.aged, true);
        assertEqual(v.notice.text, `Showing data from ${localTimeHm(ago(MIN))}`);
        assertEqual(v.notice.color, theme.orange);
        assertDeepEqual(kinds(v), ['notice', 'http-error', 'window']);
    });
    it('a failure with no status line has the notice alone', () =>
        assertDeepEqual(kinds(view(ok({stale: true}))), ['notice', 'window']));
    it('one past maxAgeMs is old with no failure', () => {
        const v = view(ok(), {fetchedAt: ago(11 * MIN)});
        assertEqual(v.aged, true);
        assertEqual(v.stale, false);
        assertDeepEqual(kinds(v), ['notice', 'window']);
        assertEqual(view(ok(), {fetchedAt: ago(10 * MIN)}).aged, false);
        assertEqual(cardModel(ok(), opts({fetchedAt: ago(1e12)})).aged, false);
    });
    it('one of another day is dated', () => {
        const at = ago(3 * 24 * 60 * MIN);
        const {text} = view(ok(), {fetchedAt: at}).notice;
        assertEqual(text, `Showing data from ${resetClock(at, NOW)}`);
        assertEqual(text.includes('Nov 22'), true);
    });
    it('comes after the incident', () => {
        const v = view(ok({stale: true, lastError: {}}), {incident});
        assertEqual(popupRows(v)[0].text, 'API down');
        assertDeepEqual(kinds(v), ['text', 'notice', 'http-error', 'window']);
    });
    it('nothing to show, nothing to date', () => {
        for (const res of [undefined, {ok: false, kind: 'loading'}, {ok: false, kind: 'error', message: 'x'}]) {
            assertEqual(view(res).aged, false);
            assertEqual(view(res).notice, null);
        }
    });
});

describe('headerSummary', () => {
    const of = (res, extra = {}) => headerSummary(res, {...opts(), ...extra});
    const at = (percent, resetsAt) => ({...stubAdapter(), peakUsage: () => ({percent, resetsAt})});
    const red = severityColor(Severity.CRITICAL, theme);

    it('the percentage nearest to its limit and its countdown', () => {
        const adapter = at(95, new Date(NOW.getTime() + 70 * 60_000));
        assertDeepEqual(of(ok(), {adapter: {...adapter, severity: () => Severity.CRITICAL}}), {text: '95% · 1h 10m', color: red});
    });
    it('no reset, no countdown', () => assertEqual(of(ok(), {adapter: at(0, null)}).text, '0%'));
    it('an old reading is marked', () => assertEqual(of(ok(), {adapter: at(62, null), aged: true}).text, '62% ⏸'));
    it('a balance alone has nothing to say but its age', () => {
        assertEqual(of(ok(), {adapter: at(null, null)}).text, '');
        assertEqual(of(ok(), {adapter: at(null, null), aged: true}).text, '⏸');
    });
    it('an error, a first fetch in flight, none yet', () => {
        assertDeepEqual(of({ok: false, kind: 'error', message: 'x'}), {text: '⚠', color: red});
        assertDeepEqual(of({ok: false, kind: 'loading'}), {text: '…', color: null});
        assertDeepEqual(of(undefined), {text: '', color: null});
    });
    it('the card carries it, with its age', () => {
        assertEqual(cardModel(ok(), opts()).summary.text.endsWith('⏸'), false);
        assertEqual(cardModel(ok({stale: true}), opts()).summary.text.endsWith(' ⏸'), true);
        assertEqual(cardModel(undefined, opts()).summary.text, '');
    });
});

system.exit(summary());
