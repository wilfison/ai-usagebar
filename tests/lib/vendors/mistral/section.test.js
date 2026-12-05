import system from 'system';

import {buildSection} from '../../../../lib/vendors/mistral/section.js';
import {parseBudget, parseSubscription} from '../../../../lib/vendors/mistral/parser.js';
import {defaultTheme} from '../../../../lib/theme.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {budget} from './fixtures.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const theme = defaultTheme();
const NOW = new Date('2026-11-20T00:00:00Z');
const META = {stale: false, lastError: null, fetchedAt: NOW};
const windows = m => m.rows.filter(r => r.kind === 'window');

describe('buildSection (mistral)', () => {
    it('one row per budget, no pace marker', () => {
        const m = buildSection(parseBudget(budget(), parseSubscription('{"plan_name":"EDU"}')), META, renderCtx({now: NOW, theme}));
        assertEqual(m.title, 'Mistral');
        assertEqual(m.plan, 'EDU');
        assertEqual(windows(m).map(r => r.title).join('|'), 'API budget|Vibe Code budget');
        assertEqual(windows(m)[0].subtitle.startsWith('of $15.00 · '), true);
        assertEqual(windows(m)[0].elapsedPct, undefined);
    });
    it('marks pay-as-you-go', () => {
        const m = buildSection(parseBudget(budget(b => {
            b.vibe_budget.payg_enabled = true;
        })), META, renderCtx({now: NOW, theme}));
        assertEqual(windows(m)[1].subtitle.includes('pay-as-you-go on'), true);
        assertEqual(m.plan, 'Mistral');
    });
    it('no API row without the API budget', () => {
        const m = buildSection(parseBudget(budget(b => {
            delete b.api_budget;
        })), META, renderCtx({now: NOW, theme}));
        assertEqual(windows(m).length, 1);
    });
});

system.exit(summary());
