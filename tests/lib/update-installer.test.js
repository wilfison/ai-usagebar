import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

import {Updater} from '../../lib/update-installer.js';
import {SHA256_URL, ZIP_NAME, ZIP_URL, UUID} from '../../lib/update-install.js';
import {updateIo} from '../../lib/update-io.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

const USER = '/home/u/.local/share/gnome-shell/extensions';
const DIR = `${USER}/${UUID}`;
const RUNNING = '1.19.0';

function runSync(thunk) {
    const loop = GLib.MainLoop.new(null, false);
    let value, err, done = false;
    Promise.resolve().then(thunk).then(v => { value = v; done = true; loop.quit(); },
        e => { err = e; done = true; loop.quit(); });
    if (!done)
        loop.run();
    if (err)
        throw err;
    return value;
}

function fixture(name) {
    const dir = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
    const [, bytes] = Gio.File.new_for_path(`${dir}/../fixtures/update/${name}`).load_contents(null);
    return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

const ZIP = fixture('deflate.zip');     // uuid ours, version-name 9.0.0
const meta = version => JSON.stringify({uuid: UUID, 'version-name': version});
const ok = body => ({status: 200, headers: {}, bodyBytes: typeof body === 'string' ? new TextEncoder().encode(body) : body, error: null});

// The real sha256 and inflate: both are plain computations on the bytes, and
// the inflate is what reads the deflate fixture.
function setup({symlink = false, git = false, sha = null, zip = ZIP, http = null, io = {}} = {}) {
    const calls = {http: [], run: [], written: [], removed: [], tmp: 0};
    let disk = meta(RUNNING);
    const shaText = sha ?? `${updateIo.sha256(zip)}  ${ZIP_NAME}\n`;
    const answers = {[SHA256_URL]: ok(shaText), [ZIP_URL]: ok(zip)};
    const fakeIo = {
        userExtensionsDir: () => USER,
        isSymlink: async () => (typeof symlink === 'function' ? symlink() : symlink),
        exists: async path => path === `${DIR}/.git` && git,
        readText: async () => disk,
        sha256: updateIo.sha256,
        inflateRaw: updateIo.inflateRaw,
        makeTmpDir: () => `/tmp/ai-usagebar-update-${++calls.tmp}`,
        writeFile: async (path, bytes) => calls.written.push([path, bytes.length]),
        removeTree: async path => calls.removed.push(path),
        findProgram: () => '/usr/bin/gnome-extensions',
        run: async argv => {
            calls.run.push(argv);
            disk = meta('9.0.0');
            return {status: 0, output: ''};
        },
        removeStale: async () => {},
        ...io,
    };
    const fakeHttp = async opts => {
        calls.http.push(opts);
        return http ? http(opts, answers) : answers[opts.url];
    };
    const make = (shellMajor = '51') => new Updater({
        extensionDir: DIR, cancellable: new Gio.Cancellable(), shellMajor, http: fakeHttp, io: fakeIo,
    });
    return {updater: make(), make, calls, setDisk: v => (disk = v)};
}

const install = updater => runSync(async () => {
    await updater.ready();
    return updater.install(RUNNING);
});

describe('Updater.ready and canInstall', () => {
    it('a real directory in the user dir', () => {
        const {updater} = setup();
        assertEqual(updater.canInstall(), false, 'before ready()');
        runSync(() => updater.ready());
        assertEqual(updater.canInstall(), true);
    });
    it('a git checkout cloned in place', () => {
        const {updater, calls} = setup({git: true});
        runSync(() => updater.ready());
        assertEqual(updater.canInstall(), false);
        assertDeepEqual(install(updater), {ok: false, reason: 'symlink'});
        assertEqual(calls.http.length, 0);
    });
    it('a symlink or a failed check', () => {
        for (const symlink of [true, null]) {
            const {updater} = setup({symlink});
            runSync(() => updater.ready());
            assertEqual(updater.canInstall(), false, String(symlink));
        }
    });
    it('diskVersion reads metadata.json, null when unreadable', () => {
        const {updater, setDisk} = setup();
        assertEqual(runSync(() => updater.diskVersion()), RUNNING);
        setDisk(null);
        assertEqual(runSync(() => updater.diskVersion()), null);
        setDisk('{"version-name": "<b>"}');
        assertEqual(runSync(() => updater.diskVersion()), null);
    });
});

describe('Updater.install refusals', () => {
    it('cannot install: no request', () => {
        const {updater, calls} = setup({symlink: true});
        assertDeepEqual(install(updater), {ok: false, reason: 'symlink'});
        assertEqual(calls.http.length, 0);
    });
    it('became a symlink between ready() and install(): no request', () => {
        let n = 0;
        const {updater, calls} = setup({symlink: () => n++ > 0});
        assertDeepEqual(install(updater), {ok: false, reason: 'symlink'});
        assertEqual(calls.http.length, 0);
    });
    it('a 404 on the .sha256 or on the zip: nothing written', () => {
        for (const url of [SHA256_URL, ZIP_URL]) {
            const {updater, calls} = setup({
                http: (opts, answers) => (opts.url === url ? {...ok(''), status: 404} : answers[opts.url]),
            });
            assertDeepEqual(install(updater), {ok: false, reason: 'http'}, url);
            assertEqual(calls.written.length, 0);
        }
    });
    it('too large: nothing written', () => {
        const {updater, calls} = setup({
            http: (opts, answers) => (opts.url === ZIP_URL
                ? {...ok(''), error: {kind: 'too_large', message: 'x'}} : answers[opts.url]),
        });
        assertDeepEqual(install(updater), {ok: false, reason: 'too_large'});
        assertEqual(calls.written.length, 0);
    });
    it('another hash: nothing written, no subprocess', () => {
        const {updater, calls} = setup({sha: `${'0'.repeat(64)}  ${ZIP_NAME}\n`});
        assertDeepEqual(install(updater), {ok: false, reason: 'checksum'});
        assertEqual(calls.written.length + calls.run.length, 0);
    });
    it('a newer version already on disk: no subprocess', () => {
        const {updater, calls, setDisk} = setup();
        setDisk(meta('10.0.0'));
        assertDeepEqual(install(updater), {ok: false, reason: 'version'});
        assertEqual(calls.run.length, 0);
    });
    it('another uuid, or a version that is not newer: no subprocess', () => {
        const {updater, calls} = setup({zip: fixture('stored.zip')});
        assertDeepEqual(runSync(async () => {
            await updater.ready();
            return updater.install('9.0.0');
        }), {ok: false, reason: 'version'});
        assertEqual(calls.run.length, 0);
        const other = setup({zip: fixture('no-metadata.zip')});
        assertDeepEqual(install(other.updater), {ok: false, reason: 'zip'});
        assertEqual(other.calls.run.length, 0);
    });
    it('a release without the running shell in shell-version: no subprocess', () => {
        const {make, calls} = setup();
        assertDeepEqual(install(make('47')), {ok: false, reason: 'shell'});
        assertEqual(calls.written.length + calls.run.length, 0);
    });
    it('no gnome-extensions: no_binary, temp dir removed', () => {
        const {updater, calls} = setup({io: {findProgram: () => null}});
        assertDeepEqual(install(updater), {ok: false, reason: 'no_binary'});
        assertDeepEqual(calls.removed, ['/tmp/ai-usagebar-update-1']);
    });
    it('the subprocess exits 1: subprocess, temp dir removed', () => {
        const {updater, calls} = setup({io: {run: async () => ({status: 1, output: 'boom'})}});
        assertDeepEqual(install(updater), {ok: false, reason: 'subprocess'});
        assertDeepEqual(calls.removed, ['/tmp/ai-usagebar-update-1']);
    });
    it('another version on disk afterwards: verify', () => {
        const {updater} = setup({io: {run: async () => ({status: 0, output: ''})}});
        assertDeepEqual(install(updater), {ok: false, reason: 'verify'});
    });
    it('a throwing write still resolves', () => {
        const {updater, calls} = setup({io: {writeFile: async () => {
            throw new Error('disk full');
        }}});
        assertDeepEqual(install(updater), {ok: false, reason: 'error'});
        assertEqual(calls.removed.length, 1);
    });
});

describe('Updater.install', () => {
    it('success: the argv, the temp dir removed, the version from the zip', () => {
        const {updater, calls} = setup();
        assertDeepEqual(install(updater), {ok: true, version: '9.0.0'});
        assertDeepEqual(calls.run, [['/usr/bin/gnome-extensions', 'install', '--force', `/tmp/ai-usagebar-update-1/${ZIP_NAME}`]]);
        assertDeepEqual(calls.written, [[`/tmp/ai-usagebar-update-1/${ZIP_NAME}`, ZIP.length]]);
        assertDeepEqual(calls.removed, ['/tmp/ai-usagebar-update-1']);
        assertEqual(calls.http.every(o => o.redirectHosts.length === 1 && o.maxBytes > 0), true);
        assertEqual(updater.installing, false);
    });
    it('two calls at once, from two instances: one download', () => {
        const {make, calls} = setup();
        const a = make(), b = make();
        const [ra, rb, busy] = runSync(async () => {
            await Promise.all([a.ready(), b.ready()]);
            const pa = a.install(RUNNING);
            const pb = b.install(RUNNING);
            const during = [a.installing, b.installing];
            return [await pa, await pb, during];
        });
        assertDeepEqual(ra, {ok: true, version: '9.0.0'});
        assertDeepEqual(rb, ra);
        assertDeepEqual(busy, [true, true]);
        assertEqual(calls.http.length, 2);
        assertEqual(calls.run.length, 1);
    });
    it('cancelled during the download: cancelled, nothing written', () => {
        const {updater, calls} = setup({
            http: opts => new Promise(resolve => {
                opts.cancellable.connect(() => resolve({...ok(''), status: 0, error: {kind: 'cancelled', message: 'x'}}));
            }),
        });
        const result = runSync(async () => {
            await updater.ready();
            const pending = updater.install(RUNNING);
            updater._cancellable.cancel();
            return pending;
        });
        assertDeepEqual(result, {ok: false, reason: 'cancelled'});
        assertEqual(calls.written.length, 0);
    });
});

describe('Updater with AI_USAGEBAR_FAKE_UPDATE', () => {
    const fakeDev = result => ({fakeUpdate: {version: '99.0.0', fail: !result.ok}, fakeInstall: async () => result});
    const make = (result, calls) => new Updater({
        extensionDir: '/home/u/Projects/ai-usagebar', cancellable: new Gio.Cancellable(), devFetch: fakeDev(result),
        http: async () => calls.push('http'), io: {...updateIo, isSymlink: async () => true, run: async () => calls.push('run')},
    });
    it('a checkout can install, nothing is downloaded or run, the disk then reads the version', () => {
        const calls = [];
        const updater = make({ok: true, version: '99.0.0'}, calls);
        assertEqual(updater.canInstall(), false, 'before ready()');
        assertDeepEqual(install(updater), {ok: true, version: '99.0.0'});
        assertEqual(updater.canInstall(), true);
        assertEqual(runSync(() => updater.diskVersion()), '99.0.0');
        assertDeepEqual(calls, []);
    });
    it(':fail resolves as the subprocess failing', () => {
        const calls = [];
        assertDeepEqual(install(make({ok: false, reason: 'subprocess'}, calls)), {ok: false, reason: 'subprocess'});
        assertDeepEqual(calls, []);
    });
});

system.exit(summary());
