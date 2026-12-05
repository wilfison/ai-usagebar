import system from 'system';

import {buildSection} from '../../../../lib/vendors/minimax/section.js';
import {parseRemains} from '../../../../lib/vendors/minimax/parser.js';
import {defaultTheme} from '../../../../lib/theme.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {LIVE_BODY, GENERAL_ONLY} from './fixtures.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const theme = defaultTheme();
const NOW = new Date(1785170000000);
const META = {stale: false, lastError: null, fetchedAt: NOW};

describe('buildSection (minimax)', () => {
    it('general windows, then the video pool', () => {
        const m = buildSection(parseRemains(LIVE_BODY), META, renderCtx({now: NOW, theme}));
        assertEqual(m.title, 'MiniMax');
        assertEqual(m.plan, 'MiniMax Token Plan');
        assertEqual(m.rows.filter(r => r.kind !== 'footer').map(r => r.title).join('|'), 'Session|Weekly|Video|Video weekly');
    });
    it('no video rows without the video bucket', () => {
        const m = buildSection(parseRemains(GENERAL_ONLY), META, renderCtx({now: NOW, theme}));
        assertEqual(m.rows.filter(r => r.kind !== 'footer').length, 2);
    });
});

system.exit(summary());
