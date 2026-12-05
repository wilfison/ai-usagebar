import system from 'system';

import {FetchGuard} from '../../lib/fetch-guard.js';
import {describe, it, assertEqual, summary} from '../_assert.js';

describe('FetchGuard', () => {
    it('a lone run settles without a rerun', () => {
        const g = new FetchGuard();
        assertEqual(g.begin(), true);
        assertEqual(g.busy, true);
        assertEqual(g.end(), false);
        assertEqual(g.busy, false);
    });

    it('requests made while busy coalesce into one pending rerun', () => {
        const g = new FetchGuard();
        g.begin();
        assertEqual(g.begin(), false);
        assertEqual(g.begin(), false);
        assertEqual(g.pending, true);
        assertEqual(g.end(), true);
        assertEqual(g.pending, false);
        assertEqual(g.busy, false);
    });

    it('end with no run in flight does nothing', () => {
        const g = new FetchGuard();
        assertEqual(g.end(), false);
        g.begin();
        g.end();
        assertEqual(g.end(), false);
        assertEqual(g.begin(), true);
    });
});

system.exit(summary());
