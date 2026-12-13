import system from 'system';

import {LiveConfig} from '../../lib/live-config.js';
import {VENDOR_IDS} from '../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {testSettings} from '../_harness.js';

describe('LiveConfig', () => {
    it('read() sees a change at once, `current` after update()', () => {
        const settings = testSettings({'refresh-interval': 300});
        const live = new LiveConfig(() => settings);
        settings.set_int('refresh-interval', 600);
        assertEqual(live.read().refreshIntervalSecs, 600);
        assertEqual(live.current.refreshIntervalSecs, 300);
        live.update();
        assertEqual(live.current.refreshIntervalSecs, 600);
    });

    it('the theme and the enabled vendors follow the config', () => {
        const settings = testSettings(Object.fromEntries(VENDOR_IDS.map(id => [`${id}-enabled`, id === 'zai'])));
        const live = new LiveConfig(() => settings);
        assertDeepEqual(live.enabledIds(), ['zai']);
        settings.set_string('color-low', '#123456');
        settings.set_boolean('openai-enabled', true);
        live.update();
        assertEqual(live.theme.green, '#123456');
        assertEqual(live.enabledIds().includes('openai'), true);
    });
});

system.exit(summary());
