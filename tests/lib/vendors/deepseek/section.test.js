import system from 'system';

import {buildSection} from '../../../../lib/vendors/deepseek/section.js';
import {defaultTheme} from '../../../../lib/theme.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const theme = defaultTheme();
const NOW = new Date('2026-06-05T12:00:00Z');
const META = {stale: false, lastError: null, fetchedAt: NOW};

describe('buildSection (deepseek)', () => {
    it('renders a no-bar balance gauge + availability', () => {
        const s = {isAvailable: true, balance: 5.5, granted: 5, toppedUp: 0.5, currency: 'USD'};
        const m = buildSection(s, META, renderCtx({now: NOW, theme}));
        assertEqual(m.title, 'DeepSeek');
        assertDeepEqual(m.rows.map(r => r.kind), ['gauge', 'text', 'footer']);
        assertEqual(m.rows[0].pct, null);
        assertEqual(m.rows[0].value, '$5.50');
        assertEqual(m.rows[0].subLine, 'granted $5.00 · topped-up $0.50');
        assertEqual(m.rows[1].text, 'API available');
    });

    it('shows API unavailable', () => {
        const s = {isAvailable: false, balance: 0, granted: 0, toppedUp: 0, currency: ''};
        const m = buildSection(s, META, renderCtx({now: NOW, theme}));
        assertEqual(m.rows[1].text, 'API unavailable');
    });

    it('appends an http-error row before the footer', () => {
        const s = {isAvailable: true, balance: 5, granted: 5, toppedUp: 0, currency: 'USD'};
        const meta = {stale: true, lastError: {code: 'http', status: 401, message: 'invalid api key'}, fetchedAt: NOW};
        const m = buildSection(s, meta, renderCtx({now: NOW, theme}));
        assertDeepEqual(m.rows.map(r => r.kind), ['gauge', 'text', 'http-error', 'footer']);
        assertEqual(m.rows[2].code, 'http');
    });
});

describe('buildSection (deepseek): balance tank', () => {
    it('adds a consumption bar under the balance', () => {
        const s = {isAvailable: true, balance: 50, granted: 50, toppedUp: 0, currency: 'USD', tank: {limit: 200, pct: 75}};
        const m = buildSection(s, META, renderCtx({now: NOW, theme}));
        assertDeepEqual(m.rows.map(r => r.kind), ['gauge', 'gauge', 'text', 'footer']);
        assertEqual(m.rows[1].pct, 75);
        assertEqual(m.rows[1].subLine, '75% of $200.00 used ($50.00 left)');
    });
});

describe('buildSection (deepseek): injected translator', () => {
    const T = (s) => `«${s}»`;

    it('routes the balance gauge + availability (brand title kept verbatim)', () => {
        const s = {isAvailable: true, balance: 5.5, granted: 5, toppedUp: 0.5, currency: 'USD'};
        const m = buildSection(s, META, renderCtx({now: NOW, theme, _: T}));
        assertEqual(m.title, 'DeepSeek');
        assertEqual(m.rows[0].title, '«Balance»');
        assertEqual(m.rows[0].subLine, '«granted $5.00 · topped-up $0.50»');
        assertEqual(m.rows[1].text, '«API available»');
    });
});

system.exit(summary());
