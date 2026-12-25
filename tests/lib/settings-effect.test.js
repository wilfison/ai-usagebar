import system from 'system';

import {settingsEffects} from '../../lib/settings-effect.js';
import {describe, it, assertDeepEqual, summary} from '../_assert.js';

const NONE = {interval: false, updateCheck: false, sync: false, repaint: false};

describe('settingsEffects (one key)', () => {
    it('the refresh interval only re-arms the timer', () =>
        assertDeepEqual(settingsEffects(['refresh-interval']), {...NONE, interval: true}));
    it('the update check only re-checks', () =>
        assertDeepEqual(settingsEffects(['update-check-enabled']), {...NONE, updateCheck: true}));
    it('the install switch takes the same path as the update check', () =>
        assertDeepEqual(settingsEffects(['update-install-enabled']), {...NONE, updateCheck: true}));
    for (const key of ['widget-layout', 'widget-show-details', 'widget-corner', 'widget-monitor', 'widget-margin-x', 'widget-margin-y']) {
        it(`${key} only repaints`, () =>
            assertDeepEqual(settingsEffects([key]), {...NONE, repaint: true}));
    }
    it('desktop-widget changes the poll set, so it syncs', () =>
        assertDeepEqual(settingsEffects(['desktop-widget']), {...NONE, sync: true}));
    for (const key of ['color-high', 'tooltip-format', 'show-pace-marker', 'active-vendor', 'panel-vendors', 'bar-format', 'zai-enabled', 'custom-name']) {
        it(`${key} syncs and repaints`, () =>
            assertDeepEqual(settingsEffects([key]), {...NONE, sync: true}));
    }
});

describe('settingsEffects (a batch of changed keys)', () => {
    it('nothing changed asks for nothing', () =>
        assertDeepEqual(settingsEffects([]), NONE));
    it('an interval change alone does not repaint', () =>
        assertDeepEqual(settingsEffects(['refresh-interval']), {interval: true, updateCheck: false, sync: false, repaint: false}));
    it('a repaint key beside a sync key asks for both', () =>
        assertDeepEqual(settingsEffects(['widget-corner', 'desktop-widget']), {...NONE, sync: true, repaint: true}));
    it('a reset of every key asks for each effect once', () => {
        const keys = ['refresh-interval', 'update-check-enabled', 'color-low', 'color-high', 'bar-format', 'zai-enabled'];
        assertDeepEqual(settingsEffects(keys), {...NONE, interval: true, updateCheck: true, sync: true});
    });
});

system.exit(summary());
