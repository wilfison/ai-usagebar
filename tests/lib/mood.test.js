import system from 'system';
import GLib from 'gi://GLib';

import {Mood, moodFor, mascotIconName, resultMood, worstMood} from '../../lib/mood.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

const [testFile] = GLib.filename_from_uri(import.meta.url);
const ICONS = GLib.build_filenamev([GLib.path_get_dirname(testFile), '..', '..', 'icons']);

describe('moodFor', () => {
    it('changes at 50, 75, 90 and 100', () => {
        assertDeepEqual([0, 49, 50, 74, 75, 89, 90, 99, 100, 130].map(moodFor), [
            Mood.HAPPY, Mood.HAPPY, Mood.SUSPICIOUS, Mood.SUSPICIOUS, Mood.ANGRY,
            Mood.ANGRY, Mood.SPARKING, Mood.SPARKING, Mood.BROKEN, Mood.BROKEN,
        ]);
    });
});

describe('resultMood', () => {
    const adapter = {
        peakUsage: s => ({percent: s.pct, resetsAt: null}),
        severity: s => s.severity,
    };
    const mood = snapshot => resultMood({ok: true, snapshot}, adapter);

    it('follows the severity of the vendor, not its percentage', () => {
        assertEqual(mood({pct: 10, severity: 'low'}), Mood.HAPPY);
        assertEqual(mood({pct: 10, severity: 'critical'}), Mood.SPARKING);
    });
    it('a window used up breaks it', () => assertEqual(mood({pct: 100, severity: 'critical'}), Mood.BROKEN));
    it('a balance with no percentage has the mood of its severity', () =>
        assertEqual(mood({pct: null, severity: 'high'}), Mood.ANGRY));
    it('a failure, a load and no result have no mood', () => {
        assertEqual(resultMood({ok: false, kind: 'error'}, adapter), null);
        assertEqual(resultMood({ok: false, kind: 'loading'}, adapter), null);
        assertEqual(resultMood(undefined, adapter), null);
    });
});

describe('worstMood', () => {
    it('picks the one nearest to the limit', () =>
        assertEqual(worstMood([Mood.HAPPY, null, Mood.SPARKING, Mood.ANGRY]), Mood.SPARKING));
    it('nothing to pick from', () => {
        assertEqual(worstMood([null]), null);
        assertEqual(worstMood([]), null);
    });
});

describe('mascotIconName', () => {
    for (const mood of Object.values(Mood)) {
        for (const symbolic of [false, true]) {
            const name = mascotIconName(mood, {symbolic});
            it(`icons/${name}.svg exists`, () => {
                assertEqual(name.endsWith('-symbolic'), symbolic);
                assertEqual(GLib.file_test(GLib.build_filenamev([ICONS, `${name}.svg`]), GLib.FileTest.IS_REGULAR), true);
            });
        }
    }
});

system.exit(summary());
