import system from 'system';

import {Mood} from '../../lib/mood.js';
import {shownMood} from '../../lib/shown-mood.js';
import {fakeSnapshot} from '../../lib/vendors/anthropic/parser.js';
import {describe, it, assertEqual, summary} from '../_assert.js';

const PCTS = Object.freeze({base: 40, elapsed: 0, session: 40, weekly: 40, sonnet: 40, scoped: 40, credits: 40});
const at = pcts => ({ok: true, snapshot: fakeSnapshot({...PCTS, ...pcts}), stale: false, cacheAgeMs: 0});
const showing = results => ({shownResult: id => results[id]});

describe('shownMood', () => {
    it('is the mood of the fullest window', () =>
        assertEqual(shownMood(showing({anthropic: at({weekly: 95})}), ['anthropic']), Mood.SPARKING));
    it('is the one of the vendor nearest to its limit, past a failed one', () => {
        const c = showing({anthropic: at({session: 100}), openai: {ok: false, kind: 'error', code: 'failed', message: 'x'}});
        assertEqual(shownMood(c, ['openai', 'anthropic']), Mood.BROKEN);
        assertEqual(shownMood(c, ['openai']), null);
    });
    it('is null before the first result and with no vendor', () => {
        assertEqual(shownMood(showing({}), ['anthropic']), null);
        assertEqual(shownMood(showing({}), []), null);
    });
});

system.exit(summary());
