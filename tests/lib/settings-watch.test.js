import system from 'system';

import {SettingsWatch} from '../../lib/settings-watch.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {fakeTimers, testSettings} from '../_harness.js';

function setup() {
    const settings = testSettings();
    const timers = fakeTimers();
    const events = [];
    const watch = new SettingsWatch({
        settings, timers,
        onSecrets: () => events.push('secrets'),
        onPrimary: () => events.push('primary'),
        onKeys: keys => events.push(keys),
    });
    return {settings, timers, events, watch};
}

describe('SettingsWatch', () => {
    it('hands over the keys of one turn once, then starts afresh', () => {
        const {settings, timers, events} = setup();
        settings.set_int('refresh-interval', 600);
        settings.set_boolean('usage-trend', false);
        settings.set_int('refresh-interval', 900);
        assertDeepEqual(events, []);
        assertEqual(timers.of('idle').length, 1);
        timers.fire('idle');
        assertDeepEqual(events, [['refresh-interval', 'usage-trend']]);
        settings.set_int('refresh-interval', 600);
        timers.fire('idle');
        assertDeepEqual(events[1], ['refresh-interval']);
    });

    it('tells of a secret at once, outside the batch', () => {
        const {settings, timers, events} = setup();
        settings.set_strv('keyring-secrets', ['zai-api-key']);
        settings.set_uint('keyring-revision', 1);
        assertDeepEqual(events, ['secrets', 'secrets']);
        assertEqual(timers.live.size, 0);
    });

    it('tells of the primary vendor at once, and keeps the key in the batch', () => {
        const {settings, timers, events} = setup();
        settings.set_string('primary-vendor', 'openai');
        assertDeepEqual(events, ['primary']);
        timers.fire('idle');
        assertDeepEqual(events[1], ['primary-vendor']);
    });

    it('destroy drops the pending idle and the handler', () => {
        const {settings, timers, events, watch} = setup();
        settings.set_int('refresh-interval', 600);
        watch.destroy();
        assertEqual(timers.live.size, 0);
        settings.set_int('refresh-interval', 900);
        assertEqual(timers.live.size, 0);
        assertDeepEqual(events, []);
    });
});

system.exit(summary());
