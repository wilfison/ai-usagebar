import system from 'system';

import {buildSection} from '../../../../lib/vendors/grok/section.js';
import {defaultTheme} from '../../../../lib/theme.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const theme = defaultTheme();
const NOW = new Date('2026-06-05T12:00:00Z');
const META = {stale: false, lastError: null, fetchedAt: NOW};
const build = snap => buildSection({currency: 'USD', ...snap}, META, renderCtx({now: NOW, theme}));

describe('buildSection (grok)', () => {
    it('a balance gauge with no bar', () => {
        const m = build({balance: 25});
        assertEqual(m.title, 'Grok (xAI)');
        assertDeepEqual(m.rows.map(r => r.kind), ['gauge', 'footer']);
        assertEqual(m.rows[0].value, '$25.00');
        assertEqual(m.rows[0].pct, null);
        assertEqual(m.rows[0].subLine, 'Prepaid API credit');
    });
    it('a low balance is red', () => assertEqual(build({balance: 0.5}).rows[0].color, theme.red));
    it('a tank adds the consumption bar', () => {
        const m = build({balance: 50, tank: {limit: 200, pct: 75}});
        assertEqual(m.rows[1].pct, 75);
        assertEqual(m.rows[1].subLine, '75% of $200.00 used ($50.00 left)');
    });
});

system.exit(summary());
