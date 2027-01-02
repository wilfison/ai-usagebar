// ui/autoEnable.js over in-memory settings and real files: it needs no shell.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

import {autoEnable} from '../../ui/autoEnable.js';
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
        pass: (cancellable = new Gio.Cancellable()) => runSync(autoEnable(settings, cancellable)),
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
        m.pass(cancellable);
        assertEqual(m.written('kimi'), null);
        assertDeepEqual(m.known(), []);
    }));

    it('a switch used while the files are looked up is the user\'s', withSettings(m => {
        m.login('kimi');
        const running = autoEnable(m.settings, new Gio.Cancellable());
        m.settings.set_boolean('kimi-enabled', false);
        runSync(running);
        assertEqual(m.isOn('kimi'), false);
    }));
});

system.exit(summary());
