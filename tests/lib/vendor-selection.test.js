import system from 'system';

import {VendorSelection} from '../../lib/vendor-selection.js';
import {readConfig} from '../../lib/config.js';
import {VENDOR_IDS} from '../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {testSettings} from '../_harness.js';

// Anthropic (active), OpenAI and Z.AI enabled; synced once.
function setup(overrides = {}) {
    const enabled = ['anthropic', 'openai', 'zai'];
    const settings = testSettings({
        ...Object.fromEntries(VENDOR_IDS.map(id => [`${id}-enabled`, enabled.includes(id)])), ...overrides,
    });
    const read = () => readConfig(settings);
    const selection = new VendorSelection({settings, readConfig: read});
    const first = selection.sync(read());
    return {selection, settings, read, first, active: () => settings.get_string('active-vendor')};
}

describe('VendorSelection', () => {
    it('sync() answers what joined the poll set and whether the active vendor moved', () => {
        const {selection, settings, read, first} = setup();
        assertDeepEqual(first, {added: ['anthropic'], activeChanged: true});
        assertDeepEqual(selection.sync(read()), {added: [], activeChanged: false});
        settings.set_strv('panel-vendors', ['anthropic', 'openai']);
        assertDeepEqual(selection.sync(read()), {added: ['openai'], activeChanged: false});
        assertEqual(selection.isPolled('openai'), true);
        assertEqual(selection.isPolled('zai'), false);
    });

    it('with no vendor enabled there is no active vendor and nothing to poll', () => {
        const none = Object.fromEntries(VENDOR_IDS.map(id => [`${id}-enabled`, false]));
        const {selection, first, active} = setup({...none, 'active-vendor': 'anthropic'});
        assertEqual(selection.activeId, null);
        assertDeepEqual(selection.pollIds, []);
        assertDeepEqual(first, {added: [], activeChanged: false});
        assertEqual(selection.cycle(+1), null);
        assertEqual(active(), 'anthropic');
    });

    it('two scrolls before a sync move two vendors on', () => {
        const {selection, active} = setup();
        assertEqual(selection.cycle(+1), 'openai');
        assertEqual(selection.cycle(+1), 'zai');
        assertEqual(active(), 'zai');
        assertEqual(selection.activeId, 'anthropic');
    });

    it('a scroll selects nothing with pinned segments', () => {
        const {selection, active} = setup({'panel-vendors': ['anthropic']});
        const before = active();
        assertEqual(selection.cycle(+1), null);
        assertEqual(active(), before);
    });

    it('a click selects before any sync, and nothing for null', () => {
        const {selection, active} = setup();
        selection.focus('openai');
        assertEqual(selection.activeId, 'openai');
        assertEqual(active(), 'openai');
        selection.focus(null);
        assertEqual(selection.activeId, 'openai');
    });

    it('a new primary vendor becomes the active one', () => {
        const {selection, settings, active} = setup();
        settings.set_string('primary-vendor', 'zai');
        selection.selectPrimary();
        assertEqual(active(), 'zai');
    });
});

system.exit(summary());
