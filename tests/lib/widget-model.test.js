import system from 'system';

import {readConfig} from '../../lib/config.js';
import {defaultTheme} from '../../lib/theme.js';
import {ADAPTERS} from '../../lib/vendors/registry.js';
import {cornerPosition, listScrollHeight, widgetMonitorIndex, widgetMessage, widgetRows, widgetTab} from '../../lib/widget-model.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {testSettings} from '../_harness.js';

// The geometry values are upstream's gnome-extension/widget-model.test.mjs.
describe('cornerPosition', () => {
    const area = {x: 100, y: 30, width: 1000, height: 800};
    const size = {width: 400, height: 300};
    const at = (corner, x, y, box = size) => cornerPosition(area, box, corner, x, y);

    it('puts the box in each corner of the area', () => {
        assertDeepEqual(at('top-left', 10, 20), [110, 50]);
        assertDeepEqual(at('top-right', 10, 20), [690, 50]);
        assertDeepEqual(at('bottom-left', 10, 20), [110, 510]);
        assertDeepEqual(at('bottom-right', 10, 20), [690, 510]);
    });
    it('a margin larger than the room stops at the opposite edge', () => {
        assertDeepEqual(at('top-left', 2000, 2000), [700, 530]);
        assertDeepEqual(at('bottom-left', 2000, 2000), [700, 30]);
    });
    it('a negative margin counts as none', () => assertDeepEqual(at('top-right', -10, -20), [700, 30]));
    it('a box larger than the area stays at its top left', () =>
        assertDeepEqual(at('bottom-right', 10, 20, {width: 1200, height: 900}), [100, 30]));
});

describe('widgetMonitorIndex', () => {
    it('0 is the primary monitor', () => assertEqual(widgetMonitorIndex(0, 1, 2), 1));
    it('n is the n-th monitor', () => {
        assertEqual(widgetMonitorIndex(1, 1, 2), 0);
        assertEqual(widgetMonitorIndex(2, 0, 2), 1);
    });
    it('a missing monitor falls back to the primary one', () => {
        assertEqual(widgetMonitorIndex(3, 0, 2), 0);
        assertEqual(widgetMonitorIndex(2, 0, 1), 0);
    });
});

describe('listScrollHeight', () => {
    it('is natural while the card fits', () => {
        assertEqual(listScrollHeight(300, 100, 1000, 32, 120), -1);
        assertEqual(listScrollHeight(836, 100, 1000, 32, 120), -1);
    });
    it('is what the chrome and the margins leave otherwise', () =>
        assertEqual(listScrollHeight(900, 100, 1000, 32, 120), 836));
    it('wins over the margins up to the minimum', () =>
        assertEqual(listScrollHeight(900, 100, 400, 200, 120), 120));
    it('never exceeds the real room', () => {
        assertEqual(listScrollHeight(900, 100, 150, 200, 120), 50);
        assertEqual(listScrollHeight(900, 100, 80, 20, 120), 0);
    });
});

describe('widgetRows', () => {
    const window = {kind: 'window', title: 'Session', trend: [1, 2]};
    const gauge = {kind: 'gauge', title: 'Credits'};
    const text = {kind: 'text', text: 'loose'};
    const spacer = {kind: 'spacer'};
    const error = {kind: 'http-error', status: 'HTTP 500', lines: ['user@example.com']};
    const footer = {kind: 'footer', text: 'Updated 14:02'};
    const sessions = [
        {kind: 'group-heading', label: 'Sessions'}, {kind: 'text', text: '1 working'},
        {kind: 'grouped', label: 'project · title'}, {kind: 'text', text: '… and 2 more sessions'},
    ];
    const resets = [{kind: 'group-heading', label: 'Resets'}, {kind: 'text', text: 'Expires tomorrow'}];
    const statusLine = {...error, lines: []};

    it('with details, the rows come as they are', () => {
        const rows = [text, window, spacer, ...sessions, error, footer];
        assertEqual(widgetRows(rows, {details: true}), rows);
    });
    it('without details, a vendor with windows keeps only them, the error status and the footer', () =>
        assertDeepEqual(widgetRows([text, window, gauge, spacer, ...resets, ...sessions, error, footer], {details: false}),
            [{...window, trend: null}, statusLine, footer]));
    it('a vendor without windows keeps its rows, but not the error body', () =>
        assertDeepEqual(widgetRows([text, gauge, ...resets, error, footer], {details: false}),
            [text, gauge, ...resets, statusLine, footer]));
    it('nor the sessions, whatever is around them', () => {
        assertDeepEqual(widgetRows([text, ...sessions, spacer, ...resets, footer], {details: false}),
            [text, spacer, ...resets, footer]);
        assertDeepEqual(widgetRows([...resets, ...sessions], {details: false}), resets);
        assertDeepEqual(widgetRows([gauge, sessions[2]], {details: false}), [gauge]);
    });
    it('an old reading has its footer marked, with or without details', () => {
        const old = {...footer, text: '⏸ Updated 14:02'};
        assertDeepEqual(widgetRows([window, footer], {details: false, stale: true}), [{...window, trend: null}, old]);
        assertDeepEqual(widgetRows([window, gauge, footer], {details: true, stale: true}), [window, gauge, old]);
    });
    it('leaves its input alone', () => {
        const rows = [window, ...sessions, error, footer];
        const before = JSON.stringify(rows);
        widgetRows(rows, {details: false});
        widgetRows(rows.slice(1), {details: false});
        assertEqual(JSON.stringify(rows), before);
    });
    it('no rows, none drawn', () => assertDeepEqual(widgetRows([], {details: false}), []));
});

describe('widgetRows: every vendor, without details', () => {
    const NOW = new Date('2026-06-10T12:00:00Z');
    const CONFIG = readConfig(testSettings());
    const DENSE = new Set(['window', 'http-error', 'footer']);
    let withWindows = 0;
    for (const [id, adapter] of Object.entries(ADAPTERS)) {
        const snap = adapter.display(adapter.fakeSnapshot(40, NOW, CONFIG), CONFIG);
        const {rows} = adapter.buildSection(snap, {stale: false, lastError: null, fetchedAt: NOW}, {now: NOW, theme: defaultTheme()});
        const windows = rows.filter(r => r.kind === 'window');
        const dense = widgetRows(rows, {details: false});
        if (windows.length > 0) {
            withWindows++;
            it(`${id}: only its ${windows.length} windows`, () => {
                assertEqual(dense.every(r => DENSE.has(r.kind)), true);
                assertEqual(dense.filter(r => r.kind === 'window').length, windows.length);
            });
        } else {
            it(`${id}: no window, so its whole section`, () => assertDeepEqual(dense, rows));
        }
    }
    it('covers both kinds of vendor', () =>
        assertEqual(withWindows > 0 && withWindows < Object.keys(ADAPTERS).length, true));
});

describe('widgetMessage', () => {
    const error = {kind: 'text', text: 'user@example.com', brief: 'HTTP 500'};
    it('an HTTP error shows its body only with details', () => {
        assertEqual(widgetMessage(error, {details: true}), error);
        assertEqual(widgetMessage(error, {details: false}).text, 'HTTP 500');
        assertEqual(error.text, 'user@example.com');
    });
    it('any other message is as it was', () => {
        const loading = {kind: 'text', text: 'Loading…'};
        assertEqual(widgetMessage(loading, {details: false}), loading);
    });
});

describe('widgetTab', () => {
    it('keeps the tab while its vendor is there', () => assertEqual(widgetTab(['a', 'b'], 'b'), 'b'));
    it('falls back to the first', () => {
        assertEqual(widgetTab(['a', 'b'], 'c'), 'a');
        assertEqual(widgetTab(['a', 'b'], null), 'a');
    });
    it('is null with none', () => assertEqual(widgetTab([], 'a'), null));
});

system.exit(summary());
