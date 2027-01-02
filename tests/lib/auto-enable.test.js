// ui/autoEnable.js over in-memory settings and real files: it needs no shell.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

import {autoEnable} from '../../ui/autoEnable.js';
import {VENDOR_IDS} from '../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {runSync, testSettings, withTempDir, writeText} from '../_harness.js';

const PATHS = {anthropic: 'anthropic-credentials-path', openai: 'openai-codex-auth-path', kimi: 'kimi-credentials-path'};
const ENV_KEYS = ['zai', 'openrouter', 'deepseek', 'kimi', 'ollama', 'moonshot', 'minimax', 'mistral', 'grok'].map(id => `${id}-api-key-env`);

// Every login path and variable points at nothing of the real machine.
function setup(dir, overrides = {}) {
    const paths = Object.fromEntries(Object.entries(PATHS).map(([id, key]) => [key, GLib.build_filenamev([dir, `${id}.json`])]));
    const settings = testSettings({...Object.fromEntries(ENV_KEYS.map(k => [k, ''])), ...paths, ...overrides});
    return {
        settings,
        login: id => writeText(paths[PATHS[id]], '{}'),
        pass: ({cancellable = new Gio.Cancellable(), unread = []} = {}) =>
            runSync(autoEnable(settings, cancellable, key => unread.includes(key))),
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
    const give = (m, id) => (PATHS[id] ? m.login(id) : m.settings.set_string(`${id}-api-key`, 'k'));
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
