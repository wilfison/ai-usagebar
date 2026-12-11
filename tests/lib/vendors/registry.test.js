import system from 'system';

import {ADAPTERS, getAdapter} from '../../../lib/vendors/registry.js';
import GLib from 'gi://GLib';

import {VENDORS, VENDOR_IDS, vendorIconName} from '../../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';

const SHAPE = {
    id: 'string',
    icon: 'string',
    vendorShort: 'string',
    fetchSnapshot: 'function',
    severity: 'function',
    peakUsage: 'function',
    placeholders: 'function',
    notifyRows: 'function',
    resetCredits: 'function',
    buildSection: 'function',
    display: 'function',
    // Capabilities: what only some vendors have, declared rather than
    // asked for by id (vendorAdapter fills the defaults).
    errorText: 'function',
    errorPlan: 'function',
    statusPage: 'object',
    contextSessions: 'boolean',
    activityDir: 'function',
};

// Optional, dev-only hooks an adapter may expose (e.g. AI_USAGEBAR_FAKE_PCT).
const OPTIONAL_SHAPE = {
    fakeSnapshot: 'function',
    // A badge derived from the config, for a provider the user names.
    shortCode: 'function',
};

describe('ADAPTERS structure', () => {
    it('registers exactly the known vendor ids', () => {
        assertDeepEqual(Object.keys(ADAPTERS).sort(), [...VENDOR_IDS].sort());
    });

    for (const [key, adapter] of Object.entries(ADAPTERS)) {
        describe(key, () => {
            for (const [prop, type] of Object.entries(SHAPE)) {
                it(`has ${prop}: ${type}`, () => {
                    assertEqual(typeof adapter[prop], type, `${key}.${prop}`);
                });
            }

            it('carries no properties beyond the contract', () => {
                const extra = Object.keys(adapter)
                    .filter(k => !(k in SHAPE) && !(k in OPTIONAL_SHAPE));
                assertEqual(extra.length, 0, `${key} extra keys: ${extra.join(',')}`);
            });

            for (const [prop, type] of Object.entries(OPTIONAL_SHAPE)) {
                it(`if present, ${prop} is ${type}`, () => {
                    if (prop in adapter)
                        assertEqual(typeof adapter[prop], type, `${key}.${prop}`);
                });
            }

            it('a status page, when declared, names where to read it and what to match', () => {
                const page = adapter.statusPage;
                if (page === null)
                    return;
                for (const k of ['cacheId', 'apiUrl', 'pageUrl'])
                    assertEqual(typeof page[k], 'string', `${key}.statusPage.${k}`);
                assertEqual(page.cacheId.startsWith('incidents/'), true, `${key}.statusPage.cacheId`);
                assertEqual(Array.isArray(page.components) && Array.isArray(page.titleNeedles), true, `${key}.statusPage lists`);
            });

            it('id matches its registry key', () => {
                assertEqual(adapter.id, key);
            });

        });
    }
});

describe('getAdapter', () => {
    it('returns the adapter for a known id', () => {
        assertEqual(getAdapter('zai'), ADAPTERS.zai);
    });

    it('falls back to anthropic for an unknown id', () => {
        assertEqual(getAdapter('nope'), ADAPTERS.anthropic);
    });
});

function iconsDir() {
    const url = import.meta.url;
    const path = url.startsWith('file://') ? url.slice('file://'.length) : url;
    let dir = GLib.path_get_dirname(path);
    for (let i = 0; i < 3; i++)
        dir = GLib.path_get_dirname(dir);
    return GLib.build_filenamev([dir, 'icons']);
}

describe('vendor marks', () => {
    for (const id of VENDOR_IDS) {
        it(`${id} has icons/${vendorIconName(id)}.svg`, () => {
            const path = GLib.build_filenamev([iconsDir(), `${vendorIconName(id)}.svg`]);
            assertEqual(GLib.file_test(path, GLib.FileTest.IS_REGULAR), true, path);
        });

        it(`${id} has its own mark or is an explicit fallback`, () => {
            const own = GLib.file_test(GLib.build_filenamev([iconsDir(), `${id}-symbolic.svg`]), GLib.FileTest.IS_REGULAR);
            assertEqual(own !== Boolean(VENDORS.find(v => v.id === id).genericIcon), true, id);
        });
    }
});

system.exit(summary());
