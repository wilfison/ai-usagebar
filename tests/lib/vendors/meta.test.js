import system from 'system';
import Gio from 'gi://Gio';

import {VENDORS} from '../../../lib/vendors.js';
import {vendorReader} from '../../../lib/config.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {extensionSchema} from '../../_harness.js';

const SCHEMA = extensionSchema();
const SCHEMA_KEYS = SCHEMA.list_keys();
const typeOf = key => SCHEMA.get_key(key).get_value_type().dup_string();
const ROW_TYPE = {switch: 'b', entry: 's', password: 's', spin: 'i', combo: 's'};
const READ_TYPE = {get_boolean: 'b', get_string: 's', get_int: 'i'};
const BLANK = {get_boolean: false, get_string: '', get_int: 0};

// Settings that log every key the vendor reads, and its GVariant type; the
// values are the schema defaults, so the descriptor's parsers see real input.
function recordingSettings() {
    const real = Gio.Settings.new_full(SCHEMA, Gio.memory_settings_backend_new(), null);
    const read = new Map();
    const settings = {};
    for (const method of Object.keys(READ_TYPE)) {
        settings[method] = key => {
            read.set(key, READ_TYPE[method]);
            // An unknown key would abort the whole file; it fails its test instead.
            return SCHEMA_KEYS.includes(key) ? real[method](key) : BLANK[method];
        };
    }
    return {settings, read};
}

// A vendor's keys that belong to no reader: its prefix but another owner.
const vendorPrefixed = id => SCHEMA_KEYS.filter(k => k.startsWith(`${id}-`) &&
    !VENDORS.some(v => v.id !== id && v.id.startsWith(`${id}-`) && k.startsWith(`${v.id}-`)));

for (const meta of VENDORS) {
    describe(`descriptor: ${meta.id}`, () => {
        const {settings, read} = recordingSettings();
        meta.config(vendorReader(settings, meta.id));
        const shown = (meta.prefs?.(s => s) ?? []).flatMap(g => g.rows);

        it('has a label and a detection flag', () => {
            assertEqual(typeof meta.label, 'string');
            const kinds = meta.detectable || [];
            assertEqual(kinds.every(k => k === 'key' || k === 'login'), true);
            // A key it is detected by is one it can have.
            assertEqual(!kinds.includes('key') || (meta.secrets ?? []).includes(`${meta.id}-api-key`), true);
        });
        it('tints only a mark of its own, with a lowercase #rrggbb', () => {
            if (!('brandColor' in meta))
                return;
            assertEqual(/^#[0-9a-f]{6}$/u.test(meta.brandColor), true, meta.brandColor);
            assertEqual(Boolean(meta.genericIcon), false);
        });
        it('reads only schema keys, with their type', () => {
            for (const [key, type] of read) {
                assertEqual(SCHEMA_KEYS.includes(key), true, key);
                assertEqual(typeOf(key), type, key);
            }
        });
        it('shows only schema keys, with their type', () => {
            for (const row of shown) {
                assertEqual(SCHEMA_KEYS.includes(row.key), true, row.key);
                assertEqual(typeOf(row.key), ROW_TYPE[row.type], row.key);
            }
        });
        it('declares as secrets only string keys of its own that it reads', () => {
            for (const key of meta.secrets ?? []) {
                assertEqual(SCHEMA_KEYS.includes(key), true, key);
                assertEqual(typeOf(key), 's', key);
                assertEqual(key.startsWith(`${meta.id}-`), true, key);
                assertEqual(read.has(key), true, key);
            }
        });
        it('refetches only on keys of its own that it reads', () => {
            for (const key of meta.refetchOn ?? []) {
                assertEqual(key.startsWith(`${meta.id}-`), true, key);
                assertEqual(read.has(key), true, key);
            }
        });
        it('reads every key of its prefix', () =>
            assertDeepEqual(vendorPrefixed(meta.id).filter(k => !read.has(k)), []));
        it('shows every key it reads, unless its page is built by hand', () => {
            if (!meta.prefs)
                return;
            const keys = new Set(shown.map(r => r.key));
            assertDeepEqual([...read.keys()].filter(k => !keys.has(k)), []);
        });
    });
}

// Every vendor directory has its descriptor, named by the directory.
const VENDOR_DIR = Gio.File.new_for_uri(import.meta.url).resolve_relative_path('../../../../lib/vendors');
const dirs = [];
const children = VENDOR_DIR.enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
for (let info = children.next_file(null); info !== null; info = children.next_file(null)) {
    if (info.get_file_type() === Gio.FileType.DIRECTORY)
        dirs.push(info.get_name());
}
const own = await Promise.all(dirs.map(async d => [d, (await import(`../../../lib/vendors/${d}/meta.js`)).META]));

describe('descriptors', () => {
    it('one per vendor directory, with that id, listed in VENDORS', () => {
        for (const [dir, meta] of own) {
            assertEqual(meta.id, dir);
            assertEqual(VENDORS.includes(meta), true, dir);
        }
        assertEqual(own.length, VENDORS.length);
    });
    it('each id appears once', () =>
        assertEqual(new Set(VENDORS.map(v => v.id)).size, VENDORS.length));
    it('are frozen', () => assertEqual(VENDORS.every(Object.isFrozen), true));
});

system.exit(summary());
