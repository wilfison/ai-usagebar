// ui/autoEnable.js over in-memory settings and real files: it needs no shell.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

import {exists} from '../../lib/gio-file.js';
import {autoEnable} from '../../ui/autoEnable.js';
import {envKeyOf, VENDORS, VENDOR_IDS} from '../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {LOGIN_PATH_KEYS, runSync, testSettings, withTempDir, writeText} from '../_harness.js';

const ENV_KEYS = VENDORS.filter(v => v.detectable.includes('key')).map(v => envKeyOf(`${v.id}-api-key`));

// Every login path and variable points at nothing of the real machine.
function setup(dir, overrides = {}) {
    const paths = Object.fromEntries(Object.entries(LOGIN_PATH_KEYS).map(([id, key]) => [key, GLib.build_filenamev([dir, `${id}.json`])]));
    const settings = testSettings({...Object.fromEntries(ENV_KEYS.map(k => [k, ''])), ...paths, ...overrides});
    return {
        settings,
        login: id => writeText(paths[LOGIN_PATH_KEYS[id]], '{}'),
        pass: ({cancellable = new Gio.Cancellable(), unread = [], ...opts} = {}) =>
            runSync(autoEnable(settings, cancellable, key => unread.includes(key), opts)),
        isOn: id => settings.get_boolean(`${id}-enabled`),
        written: id => settings.get_user_value(`${id}-enabled`)?.get_boolean() ?? null,
        known: () => settings.get_strv('detected-vendors'),
    };
}

const withSettings = (fn, overrides) => withTempDir(({dir}) => fn(setup(dir, overrides), dir));

describe('autoEnable', () => {
    it('turns Kimi on at the pass that finds its login, and records it', withSettings(m => {
        m.pass();
        assertEqual(m.written('kimi'), null);
        assertEqual(m.known().includes('kimi'), false);
        m.login('kimi');
        m.pass();
        assertEqual(m.written('kimi'), true);
        assertEqual(m.known().includes('kimi'), true);
    }));

    it('leaves a switch the user turned off', withSettings(m => {
        m.login('kimi');
        m.settings.set_boolean('kimi-enabled', false);
        m.pass();
        assertEqual(m.isOn('kimi'), false);
    }));

    it('a login that cannot be looked up is absent, and stops no other', withTempDir(({dir}) => {
        const file = writeText(GLib.build_filenamev([dir, 'plain']), 'x');
        const m = setup(dir, {'kimi-credentials-path': `${file}/below.json`, 'deepseek-api-key': 'k'});
        m.pass();
        assertEqual(m.written('kimi'), null);
        assertEqual(m.written('deepseek'), true);
    }));

    it('a login whose lookup never answers stops no other, nor the pass', withSettings(m => {
        m.login('anthropic');
        m.settings.set_string('deepseek-api-key', 'k');
        const lookup = (file, ...rest) => (file.get_basename() === 'openai.json' ? new Promise(() => {}) : exists(file, ...rest));
        m.pass({lookup, lookupMs: 50});
        assertEqual(m.written('openai'), null);
        assertEqual(m.written('anthropic'), true);
        assertEqual(m.written('deepseek'), true);
    }));

    it('a reset while the files are looked up starts the pass over', withSettings(m => {
        m.settings.set_strv('detected-vendors', ['zai', 'deepseek']);
        m.settings.set_int('detect-revision', 1);
        m.settings.set_string('zai-api-key', 'k');
        const running = autoEnable(m.settings, new Gio.Cancellable(), () => false);
        m.settings.reset('detected-vendors');
        m.settings.reset('detect-revision');
        runSync(running);
        assertEqual(m.written('zai'), true);
        assertEqual(m.settings.get_int('detect-revision'), 1);
    }));

    it('cancelled, it writes nothing', withSettings(m => {
        m.login('kimi');
        const cancellable = new Gio.Cancellable();
        cancellable.cancel();
        m.pass({cancellable});
        assertEqual(m.written('kimi'), null);
        assertDeepEqual(m.known(), []);
        assertEqual(m.settings.get_int('detect-revision'), 0);
    }));

    it('a switch used while the files are looked up is the user\'s', withSettings(m => {
        m.login('kimi');
        const running = autoEnable(m.settings, new Gio.Cancellable());
        m.settings.set_boolean('kimi-enabled', false);
        runSync(running);
        assertEqual(m.isOn('kimi'), false);
    }));
});

// The four vendors once on by default, at the first pass of a new install and
// of one that had them recorded.
describe('autoEnable: what the first pass leaves on', () => {
    const ONCE_ON = ['anthropic', 'openai', 'zai', 'openrouter'];
    const give = (m, id) => (LOGIN_PATH_KEYS[id] ? m.login(id) : m.settings.set_string(`${id}-api-key`, 'k'));
    const INSTALLS = {
        new: {},
        old: {'detected-vendors': ['zai', 'openrouter', 'deepseek', 'kimi', 'ollama', 'moonshot', 'minimax', 'mistral', 'grok']},
    };
    for (const [install, overrides] of Object.entries(INSTALLS)) {
        for (const written of [true, false, null]) {
            for (const present of [true, false]) {
                it(`${install} install, switch ${written ?? 'never written'}, credential ${present ? 'present' : 'absent'}`, withSettings(m => {
                    for (const id of ONCE_ON) {
                        if (written !== null)
                            m.settings.set_boolean(`${id}-enabled`, written);
                        if (present)
                            give(m, id);
                    }
                    m.pass();
                    for (const id of ONCE_ON)
                        assertEqual(m.isOn(id), written ?? present, id);
                    assertEqual(m.settings.get_int('detect-revision'), 1);
                }, overrides));
            }
        }
        it(`${install} install, a key listed in the keyring but not read`, withSettings(m => {
            m.pass({unread: ['zai-api-key', 'openrouter-api-key']});
            assertEqual(m.written('zai'), true);
            assertEqual(m.written('openrouter'), true);
        }, overrides));
    }

    it('a new install with no credential ends with no vendor on', withSettings(m => {
        m.pass();
        assertDeepEqual(VENDOR_IDS.filter(id => m.isOn(id)), []);
    }));
});

system.exit(summary());
