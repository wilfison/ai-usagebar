import system from 'system';

import {buildSection} from '../../../../lib/vendors/moonshot/section.js';
import {defaultTheme} from '../../../../lib/theme.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const theme = defaultTheme();
const NOW = new Date('2026-06-05T12:00:00Z');
const META = {stale: false, lastError: null, fetchedAt: NOW};

describe('buildSection (moonshot)', () => {
    it('a balance gauge with cash and voucher', () => {
        const m = buildSection({balance: 49.5, voucher: 46.5, cash: 3, currency: 'USD'}, META, renderCtx({now: NOW, theme}));
        assertEqual(m.title, 'Moonshot');
        assertDeepEqual(m.rows.map(r => r.kind), ['gauge', 'footer']);
        assertEqual(m.rows[0].value, '$49.50');
        assertEqual(m.rows[0].subLine, 'cash $3.00 · voucher $46.50');
    });
    it('a debt keeps its sign and says inference is blocked', () => {
        const m = buildSection({balance: 0, voucher: 0, cash: -5.71, currency: 'USD'}, META, renderCtx({now: NOW, theme}));
        assertEqual(m.rows[0].subLine, 'cash -$5.71 · voucher $0.00');
        assertEqual(m.rows[1].text, 'Out of credit: inference blocked');
    });
    it('a tank adds the consumption bar', () => {
        const m = buildSection({balance: 50, voucher: 0, cash: 50, currency: 'CNY', tank: {limit: 200, pct: 75}}, META, renderCtx({now: NOW, theme}));
        assertEqual(m.rows[1].pct, 75);
        assertEqual(m.rows[1].subLine, '75% of CN¥200.00 used (CN¥50.00 left)');
    });
});

system.exit(summary());
