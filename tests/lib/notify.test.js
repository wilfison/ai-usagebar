import system from 'system';

import {
    decide,
    parseState,
    serializeState,
    Urgency,
    STATE_VERSION,
    CREDIT_WARNING_MS,
    RESET_MOVE_TOLERANCE_MS,
} from '../../lib/notify.js';
import {format as formatCountdown, resetClock} from '../../lib/countdown.js';
import {Mood} from '../../lib/mood.js';
import {localTimeHm, localDateHm} from '../../lib/format.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

const NOW = new Date('2026-06-08T12:00:00.000Z');
const R1 = new Date('2026-06-08T17:00:00.000Z');
const R2 = new Date('2026-06-08T22:00:00.000Z');
const HOUR = 3600 * 1000;

const row = (percent, resetsAt = R1, key = 'session', label = 'Session') => ({key, label, percent, resetsAt});

function run(rows, previous = null, extra = {}) {
    return decide({vendor: 'Claude', rows, credits: [], threshold: 97, previous, now: NOW, ...extra});
}

// Feeds each percentage through decide in turn, carrying the state, and
// returns how many notifications each step fired.
function sequence(steps, extra = {}) {
    let state = null;
    return steps.map(step => {
        const r = run([typeof step === 'number' ? row(step) : step], state, extra);
        state = r.state;
        return r.fired.length;
    });
}

describe('decide: threshold', () => {
    it('fires at exactly the threshold, normal urgency', () => {
        const {fired} = run([row(97)]);
        assertEqual(fired.length, 1);
        assertEqual(fired[0].urgency, Urgency.NORMAL);
    });

    it('below the threshold fires nothing', () => {
        assertEqual(run([row(96)]).fired.length, 0);
    });

    it('100% and above is critical', () => {
        assertEqual(run([row(100)]).fired[0].urgency, Urgency.CRITICAL);
    });

    it('the mood follows the usage', () => {
        assertEqual(run([row(80)], null, {threshold: 80}).fired[0].mood, Mood.ANGRY);
        assertEqual(run([row(97)]).fired[0].mood, Mood.SPARKING);
        assertEqual(run([row(100)]).fired[0].mood, Mood.BROKEN);
    });

    it('the same crossing never fires twice', () => {
        assertDeepEqual(sequence([97, 98, 100]), [1, 0, 0]);
    });

    it('97 → 96 → 97 does not re-fire (inside the hysteresis band)', () => {
        assertDeepEqual(sequence([97, 96, 97]), [1, 0, 0]);
    });

    it('97 → 90 → 97 does not re-fire (90 is exactly threshold - 7)', () => {
        assertDeepEqual(sequence([97, 90, 97]), [1, 0, 0]);
    });

    it('97 → 89 → 97 re-fires', () => {
        assertDeepEqual(sequence([97, 89, 97]), [1, 0, 1]);
    });

    it('a threshold of 7 or less re-arms at 0%', () => {
        for (const threshold of [1, 5, 7])
            assertDeepEqual(sequence([threshold, 0, threshold].map(p => row(p, null)), {threshold}), [1, 0, 1]);
    });

    it('a low threshold does not re-arm above 0%', () => {
        assertDeepEqual(sequence([5, 1, 5, 0, 5].map(p => row(p, null)), {threshold: 5}), [1, 0, 0, 0, 1]);
    });

    it('a later reset re-arms while still above the threshold', () => {
        assertDeepEqual(sequence([row(97, R1), row(98, R1), row(98, R2)]), [1, 0, 1]);
    });

    it('an earlier reset does not re-arm', () => {
        assertDeepEqual(sequence([row(97, R2), row(98, R1)]), [1, 0]);
    });

    it('a reset appearing where none was reported re-arms', () => {
        assertDeepEqual(sequence([row(97, null), row(97, null), row(97, R1)]), [1, 0, 1]);
    });

    it('a reset disappearing does not re-arm', () => {
        assertDeepEqual(sequence([row(97, R1), row(97, null)]), [1, 0]);
    });

    it('a new window re-arms inside the hysteresis band, before a reading without reset', () => {
        assertDeepEqual(sequence([row(98, R1), row(96, R2), row(100, null), row(100, null)]), [1, 0, 1, 0]);
    });

    it('two rows sharing a key are deduped apart', () => {
        const twins = [row(98, R1, 'scoped:Opus', 'Opus'), row(92, R2, 'scoped:Opus', 'Opus')];
        const first = run(twins);
        assertEqual(first.fired.length, 1);
        assertEqual(run(twins, first.state).fired.length, 0);
    });

    it('each window is keyed separately', () => {
        const {fired, state} = run([row(97), row(99, R2, 'weekly', 'Weekly')]);
        assertEqual(fired.length, 2);
        assertDeepEqual(Object.keys(state.entries).sort(), ['Claude::session', 'Claude::weekly']);
    });

    it('does not mutate the previous state', () => {
        const previous = run([row(97)]).state;
        const before = serializeState(previous);
        run([row(50)], previous);
        assertEqual(serializeState(previous), before);
    });
});

describe('decide: reset tolerance', () => {
    const MINUTE = 60 * 1000;
    const shifted = offsetMs => new Date(R1.getTime() + offsetMs);

    it('the tolerance is 90 minutes', () => assertEqual(RESET_MOVE_TOLERANCE_MS, 90 * MINUTE));

    it('a jittered reset instant is the same window', () => {
        assertDeepEqual(sequence([100, 488, 700, 59 * 1000].map(o => row(100, shifted(o)))), [1, 0, 0, 0]);
    });

    it('exactly 90 min later is the same window; 1 ms more is a new one', () => {
        assertDeepEqual(sequence([row(100, R1), row(100, shifted(RESET_MOVE_TOLERANCE_MS))]), [1, 0]);
        assertDeepEqual(sequence([row(100, R1), row(100, shifted(RESET_MOVE_TOLERANCE_MS + 1))]), [1, 1]);
    });

    it('a sliding window notifies once however far it drifts', () => {
        const steps = Array.from({length: 30}, (_v, i) => row(100, shifted(i * 5 * MINUTE)));
        assertDeepEqual(sequence(steps), [1, ...Array(29).fill(0)]);
    });

    it('a sliding reset is followed inside the hysteresis band', () => {
        let state = null;
        const at = (minute, percent) => {
            const now = new Date(NOW.getTime() + minute * MINUTE);
            const r = run([row(percent, new Date(now.getTime() + 5 * HOUR))], state, {now});
            state = r.state;
            return r.fired.length;
        };
        const alerts = [];
        for (let minute = 0; minute <= 120; minute += 5) {
            if (at(minute, 99))
                alerts.push(minute);
        }
        assertDeepEqual(alerts, [0]);
        assertEqual(state.entries['Claude::session'].notifiedAt, NOW.getTime());
        // Time just below the threshold still belongs to this crossing.
        assertDeepEqual([at(180, 96), at(240, 99)], [0, 0]);
        assertEqual(at(7 * 60, 99), 1);
    });

    it('the record follows the latest reset and keeps its notifiedAt', () => {
        const first = run([row(100, R1)]);
        const later = run([row(100, shifted(5 * MINUTE))], first.state,
            {now: new Date(NOW.getTime() + 5 * MINUTE)});
        assertDeepEqual(later.state.entries['Claude::session'],
            {notifiedAt: NOW.getTime(), resetAt: shifted(5 * MINUTE).getTime()});
    });

    it('an earlier or missing reset leaves the record alone', () => {
        const first = run([row(100, R1)]);
        for (const reset of [shifted(-700), null])
            assertEqual(run([row(100, reset)], first.state).state.entries['Claude::session'].resetAt, R1.getTime());
    });

    it('a backwards jitter then 89 min past the latest reset does not fire', () => {
        assertDeepEqual(sequence([row(100, R1), row(100, shifted(-700)), row(100, shifted(89 * MINUTE))]), [1, 0, 0]);
    });

    it('a new window fires and records its reset and time', () => {
        const first = run([row(100, R1)]);
        const t = new Date(NOW.getTime() + 5 * HOUR);
        const next = run([row(100, shifted(5 * HOUR))], first.state, {now: t});
        assertEqual(next.fired.length, 1);
        assertDeepEqual(next.state.entries['Claude::session'],
            {notifiedAt: t.getTime(), resetAt: shifted(5 * HOUR).getTime()});
    });
});

describe('decide: text', () => {
    it('title and body name the window, the body adds the reset', () => {
        const [n] = run([row(97)]).fired;
        assertEqual(n.title, 'Claude: Session at 97%');
        assertEqual(n.body, `97% of the Session used · resets ${formatCountdown(R1, NOW)} (${resetClock(R1, NOW)})`);
    });

    it('the reset has its date when it is on another day', () => {
        const now = new Date(2026, 5, 8, 9, 0);
        const body = resetsAt => run([row(97, resetsAt)], null, {now}).fired[0].body;
        const today = new Date(2026, 5, 8, 14, 5);
        const later = new Date(2026, 5, 11, 3, 4);
        assertEqual(body(today).endsWith(`(${localTimeHm(today)})`), true);
        assertEqual(body(later).endsWith(`(${localDateHm(later)})`), true);
    });

    it('without a reset the body stops after the usage', () => {
        assertEqual(run([row(97, null)]).fired[0].body, '97% of the Session used');
    });

    it('goes through the injected translator', () => {
        const [n] = run([row(97, null)], null, {_: s => `<${s}>`}).fired;
        assertEqual(n.title, '<Claude: Session at 97%>');
    });
});

describe('decide: reset credits', () => {
    const credit = (offsetMs, title = 'Full reset') => ({title, expiresAt: new Date(NOW.getTime() + offsetMs)});
    const runCredits = (credits, previous = null) =>
        decide({vendor: 'OpenAI', rows: [], credits, threshold: 97, previous, now: NOW});

    it('a credit expiring in 47 h fires once', () => {
        const first = runCredits([credit(47 * HOUR)]);
        assertEqual(first.fired.length, 1);
        assertEqual(first.fired[0].urgency, Urgency.NORMAL);
        assertEqual(runCredits([credit(47 * HOUR)], first.state).fired.length, 0);
    });

    it('exactly 48 h fires; 49 h does not', () => {
        assertEqual(runCredits([credit(CREDIT_WARNING_MS)]).fired.length, 1);
        assertEqual(runCredits([credit(49 * HOUR)]).fired.length, 0);
    });

    it('an expired credit does not fire', () => {
        assertEqual(runCredits([credit(-1000)]).fired.length, 0);
        assertEqual(runCredits([credit(0)]).fired.length, 0);
    });

    it('a credit without an expiry does not fire', () => {
        assertEqual(runCredits([{title: 'x', expiresAt: null}]).fired.length, 0);
    });

    it('two credits with one expiry fire once', () => {
        assertEqual(runCredits([credit(10 * HOUR), credit(10 * HOUR, 'Other')]).fired.length, 1);
    });

    it('the key is the expiry instant', () => {
        const c = credit(10 * HOUR);
        assertDeepEqual(Object.keys(runCredits([c]).state.entries), [`OpenAI::credit::${c.expiresAt.toISOString()}`]);
    });

    it('title and body name the expiry; an untitled credit reads Reset credit', () => {
        const c = credit(10 * HOUR, null);
        const [n] = runCredits([c]).fired;
        assertEqual(n.title, `OpenAI: reset credit expires ${localDateHm(c.expiresAt)}`);
        assertEqual(n.body, `Reset credit: redeem within ${formatCountdown(c.expiresAt, NOW)} (${resetClock(c.expiresAt, NOW)})`);
    });

    it('the expiry has its date in the body when it is on another day', () => {
        const now = new Date(2026, 5, 8, 9, 0);
        const body = expiresAt => decide({vendor: 'OpenAI', rows: [], credits: [{title: null, expiresAt}], threshold: 97, previous: null, now}).fired[0].body;
        const today = new Date(2026, 5, 8, 14, 5);
        const tomorrow = new Date(2026, 5, 9, 3, 4);
        assertEqual(body(today).endsWith(`(${localTimeHm(today)})`), true);
        assertEqual(body(tomorrow).endsWith(`(${localDateHm(tomorrow)})`), true);
    });
});

describe('state (de)serialization', () => {
    it('round-trips', () => {
        const {state} = run([row(97)]);
        assertDeepEqual(parseState(serializeState(state)), state);
        assertEqual(state.version, STATE_VERSION);
    });

    it('the old three-line text format is discarded', () => {
        assertDeepEqual(parseState('95\n1780000000000\n2026-06-08T12:00:00.000Z'), {version: STATE_VERSION, entries: {}});
    });

    it('empty, corrupt or foreign-version state counts as nothing notified', () => {
        for (const text of ['', '{', 'null', '[]', '{"version":1,"entries":{}}', '{"version":2,"entries":[]}'])
            assertDeepEqual(parseState(text), {version: STATE_VERSION, entries: {}}, text);
    });

    it('a restored state keeps a crossing marked', () => {
        const saved = serializeState(run([row(97)]).state);
        assertEqual(run([row(98)], parseState(saved)).fired.length, 0);
    });
});

describe('decide: unused weekly quota', () => {
    const ALERT = {enabled: true, percent: 50, hours: 24};
    const weekly = (percent, resetsAt = R2) => ({key: 'weekly', label: 'Weekly', percent, resetsAt, windowMs: 7 * 24 * HOUR});
    const runU = (rows, previous = null, extra = {}) => run(rows, previous, {unusedAlert: ALERT, ...extra});

    it('fires once per weekly window', () => {
        const first = runU([weekly(20)]);
        assertEqual(first.fired.length, 1);
        assertEqual(first.state.version, STATE_VERSION);
        assertEqual(runU([weekly(22)], first.state).fired.length, 0);
    });
    it('a jittered reset is the same window, a new week fires again', () => {
        const first = runU([weekly(20)]);
        assertEqual(runU([weekly(20, new Date(R2.getTime() + 60 * 1000))], first.state).fired.length, 0);
        const nextWeek = new Date(R2.getTime() + 7 * 24 * HOUR);
        const later = decide({vendor: 'Claude', rows: [weekly(20, nextWeek)], credits: [], threshold: 97,
            previous: first.state, now: new Date(NOW.getTime() + 7 * 24 * HOUR), unusedAlert: ALERT});
        assertEqual(later.fired.length, 1);
    });
    it('the text names the vendor, the unused share and the reset', () => {
        const [n] = runU([weekly(20)]).fired;
        assertEqual(n.title, 'Claude: weekly quota will reset unused');
        assertEqual(n.mood, Mood.HAPPY);
        assertEqual(n.body.endsWith(`projected unused, resets in ${formatCountdown(R2, NOW)} (${localDateHm(R2)})`), true);
        assertEqual(n.urgency, Urgency.NORMAL);
    });
    it('stays off when disabled, without the setting, or far from the reset', () => {
        assertEqual(runU([weekly(20)], null, {unusedAlert: {...ALERT, enabled: false}}).fired.length, 0);
        assertEqual(run([weekly(20)]).fired.length, 0);
        assertEqual(runU([weekly(20)], null, {unusedAlert: {...ALERT, hours: 6}}).fired.length, 0);
    });
    it('a change of binding weekly window does not notify twice', () => {
        const first = runU([weekly(30), {...weekly(28), key: 'sonnet'}]);
        assertEqual(first.fired.length, 1);
        assertEqual(runU([weekly(30), {...weekly(32), key: 'sonnet'}], first.state).fired.length, 0);
    });
    it('keeps the threshold dedupe of other rows', () => {
        const first = runU([row(98), weekly(20)]);
        assertEqual(first.fired.length, 2);
        assertEqual(runU([row(98), weekly(20)], first.state).fired.length, 0);
    });
});

system.exit(summary());
