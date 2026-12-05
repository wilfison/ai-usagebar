// Runs against a real gnome-keyring in a D-Bus session of its own: the file
// re-runs itself under dbus-run-session with an isolated HOME. Without
// dbus-run-session or gnome-keyring-daemon it reports zero tests.
import system from 'system';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {rmRf} from '../_harness.js';
import {SecretStore} from '../../lib/secret-store.js';

const STAGE = GLib.getenv('AI_USAGEBAR_KEYRING_STAGE');
const SELF = import.meta.url.replace(/^file:\/\//u, '');

if (STAGE === null) {
    if (!GLib.find_program_in_path('dbus-run-session') || !GLib.find_program_in_path('gnome-keyring-daemon')) {
        print('no dbus-run-session or gnome-keyring-daemon: skipped');
        print('0 passed, 0 failed');
        system.exit(0);
    }
    let failed = false;
    let passed = 0;
    for (const stage of ['unlocked', 'none']) {
        const home = GLib.Dir.make_tmp('ai-usagebar-keyring-XXXXXX');
        const run = GLib.build_filenamev([home, 'run']);
        GLib.mkdir_with_parents(run, 0o700);
        // A non-empty password: with an empty one no login collection is made.
        const start = stage === 'unlocked'
            ? 'printf test | gnome-keyring-daemon --unlock --components=secrets >/dev/null 2>&1; '
            : '';
        const proc = Gio.Subprocess.new(['env', '-i', `PATH=${GLib.getenv('PATH')}`, `HOME=${home}`,
            `XDG_RUNTIME_DIR=${run}`, `XDG_DATA_HOME=${home}/share`, `AI_USAGEBAR_KEYRING_STAGE=${stage}`,
            'NO_COLOR=1', 'timeout', '60', 'dbus-run-session', '--', 'sh', '-c', `${start}exec gjs -m "${SELF}"`],
        Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        const [, out] = proc.communicate_utf8(null, null);
        rmRf(home);
        const lines = out.trimEnd().split('\n');
        const tally = lines.map(l => l.match(/^(\d+) passed, (\d+) failed$/u)).find(Boolean);
        print(lines.filter(l => !/^\d+ passed, \d+ failed$/u.test(l)).join('\n'));
        passed += tally ? Number(tally[1]) : 0;
        failed ||= !proc.get_successful() || !tally || tally[2] !== '0';
    }
    // The per-stage summaries are folded into one for tests/run.js.
    print(`${passed} passed, ${failed ? 1 : 0} failed`);
    system.exit(failed ? 1 : 0);
}

const loop = new GLib.MainLoop(null, false);
// libsecret needs a running main loop, so the async body runs inside it.
const run = fn => () => {
    let result, error;
    fn().then(r => (result = r), e => (error = e)).finally(() => loop.quit());
    loop.run();
    if (error)
        throw error;
    return result;
};

async function lock() {
    const {default: Secret} = await import('gi://Secret');
    Gio._promisify(Secret.Service.prototype, 'lock', 'lock_finish');
    const service = await Secret.Service.get(Secret.ServiceFlags.LOAD_COLLECTIONS, null);
    await service.lock(service.get_collections(), null);
}

const store = new SecretStore();
if (STAGE === 'unlocked') {
    describe('SecretStore: unlocked keyring', () => {
        it('stores, reads back and clears, without a prompt', run(async () => {
            assertEqual(await store.status(), 'ok');
            assertDeepEqual(await store.lookup('zai-api-key'), {state: 'missing'});
            assertEqual(await store.store('zai-api-key', 'sk-one'), true);
            assertDeepEqual(await store.lookup('zai-api-key'), {state: 'ok', value: 'sk-one'});
            assertEqual(await store.store('zai-api-key', 'sk-two'), true);
            assertDeepEqual(await store.lookup('zai-api-key'), {state: 'ok', value: 'sk-two'});
            assertEqual(await store.clear('zai-api-key'), true);
            assertDeepEqual(await store.lookup('zai-api-key'), {state: 'missing'});
        }));
        it('a locked keyring is reported, never opened', run(async () => {
            assertEqual(await store.store('kimi-api-key', 'sk'), true);
            await lock();
            assertEqual(await store.status(), 'locked');
            assertDeepEqual(await store.lookup('kimi-api-key'), {state: 'locked'});
            assertEqual(await store.store('kimi-api-key', 'other'), false);
            assertEqual(await store.clear('kimi-api-key'), false);
        }));
    });
} else {
    describe('SecretStore: no default collection', () => {
        it('reads as unavailable and refuses to write, without a prompt', run(async () => {
            assertEqual(await store.status(), 'unavailable');
            assertEqual(await store.store('zai-api-key', 'sk'), false);
            assertDeepEqual(await store.lookup('zai-api-key'), {state: 'missing'});
        }));
    });
}
store.destroy();
system.exit(summary());
