import system from 'system';

import {settingsEffects} from '../../lib/settings-effect.js';
import {describe, it, assertDeepEqual, summary} from '../_assert.js';

const NONE = {interval: false, updateCheck: false, sync: false, rebuildTheme: false};

describe('settingsEffects (one key)', () => {
    it('the refresh interval only re-arms the timer', () =>
        assertDeepEqual(settingsEffects(['refresh-interval']), {...NONE, interval: true}));
    it('the update check only re-checks', () =>
        assertDeepEqual(settingsEffects(['update-check-enabled']), {...NONE, updateCheck: true}));
    it('a color rebuilds the theme and repaints', () =>
        assertDeepEqual(settingsEffects(['color-high']), {...NONE, sync: true, rebuildTheme: true}));
    for (const key of ['tooltip-format', 'show-pace-marker', 'active-vendor', 'panel-vendors', 'bar-format', 'zai-enabled', 'custom-name']) {
        it(`${key} syncs and repaints`, () =>
            assertDeepEqual(settingsEffects([key]), {...NONE, sync: true}));
    }
});

describe('settingsEffects (a batch of changed keys)', () => {
    it('nothing changed asks for nothing', () =>
        assertDeepEqual(settingsEffects([]), NONE));
    it('an interval change alone does not repaint', () =>
        assertDeepEqual(settingsEffects(['refresh-interval']), {interval: true, updateCheck: false, sync: false, rebuildTheme: false}));
    it('a reset of every key asks for each effect once', () => {
        const keys = ['refresh-interval', 'update-check-enabled', 'color-low', 'color-high', 'bar-format', 'zai-enabled'];
        assertDeepEqual(settingsEffects(keys), {interval: true, updateCheck: true, sync: true, rebuildTheme: true});
    });
    it('a sync key without colors keeps the theme', () =>
        assertDeepEqual(settingsEffects(['bar-format', 'update-check-enabled']), {interval: false, updateCheck: true, sync: true, rebuildTheme: false}));
});

system.exit(summary());
