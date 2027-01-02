import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

import {readJsonCredentials, updateJsonCredentials, supersededBy} from '../../../lib/oauth/creds-file.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {runSync, readText, writeText, chmod, modeOf, symlink, namesIn, withTempDir as withTempDirIn} from '../../_harness.js';

const withTempDir = fn => withTempDirIn(fn, {setup: dir => ({path: GLib.build_filenamev([dir, 'creds.json'])})});

function readError(path) {
    try {
        runSync(readJsonCredentials(path, 'login-cmd'));
    } catch (e) {
        return e;
    }
    throw new Error('expected a throw');
}

describe('readJsonCredentials', () => {
    it('answers the top-level object', withTempDir(({path}) => {
        writeText(path, '{"a":{"b":1}}');
        assertDeepEqual(runSync(readJsonCredentials(path, 'login-cmd')), {a: {b: 1}});
    }));
    it('a missing file is not-logged-in, with the path and the login hint', withTempDir(({path}) => {
        const e = readError(path);
        assertEqual(e.code, 'not-logged-in');
        assertEqual(e.credsPath, path);
        assertEqual(e.loginCommand, 'login-cmd');
        assertEqual(e.message, `credentials file not found at ${path}. Run \`login-cmd\` to re-authenticate.`);
    }));
    it('invalid JSON names the file and the hint, the reason apart', withTempDir(({path}) => {
        writeText(path, '{');
        const e = readError(path);
        assertEqual(e.message, `could not read the login at ${path}. Run \`login-cmd\` to re-authenticate.`);
        assertDeepEqual([e.code, e.credsPath, e.loginCommand], ['credentials-unreadable', path, 'login-cmd']);
        assertEqual(e.detail.startsWith('JSON.parse: '), true, e.detail);
    }));
    it('a non-object top level is refused', withTempDir(({path}) => {
        writeText(path, '[1]');
        const e = readError(path);
        assertDeepEqual([e.code, e.detail], ['credentials-unreadable', 'top-level value is not an object']);
    }));
});

describe('readJsonCredentials: an I/O failure', () => {
    it('a directory in its place is unreadable, not missing', withTempDir(({dir}) => {
        const e = readError(dir);
        assertEqual(e.code, 'credentials-unreadable');
        assertEqual(e.detail !== '', true);
    }));
});

describe('supersededBy', () => {
    it('only another, non-empty token on disk supersedes a spent one', () => {
        assertEqual(supersededBy('B', 'A'), true);
        assertEqual(supersededBy('A', 'A'), false);
        assertEqual(supersededBy('', 'A'), false);
        assertEqual(supersededBy(undefined, 'A'), false);
        assertEqual(supersededBy('B', null), false);
    });
});

describe('updateJsonCredentials', () => {
    it('merges into the file as it is on disk now, pretty-printed', withTempDir(({path}) => {
        writeText(path, '{"keep":"me","tokens":{"a":"old"}}');
        const r = runSync(updateJsonCredentials(path, doc => ({...doc, tokens: {...doc.tokens, a: 'new'}})));
        assertEqual(r.ok, true);
        assertDeepEqual(JSON.parse(readText(path)), {keep: 'me', tokens: {a: 'new'}});
        assertEqual(readText(path).includes('\n  "keep"'), true);
    }));
    it('an absent file merges into an empty object', withTempDir(({path}) => {
        assertEqual(runSync(updateJsonCredentials(path, doc => ({...doc, x: 1}))).ok, true);
        assertDeepEqual(JSON.parse(readText(path)), {x: 1});
    }));
    it('a file that cannot be parsed is left as it is, without a fallback', withTempDir(({path}) => {
        for (const text of ['{"claudeAiOauth":{"accessT', '[1,2,3]']) {
            writeText(path, text);
            const r = runSync(updateJsonCredentials(path, doc => ({...doc, y: 2}), {retryMs: 1}));
            assertEqual(r.ok, false);
            assertEqual(r.kind, 'io');
            assertEqual(readText(path), text);
        }
    }));
    it('a file that cannot be parsed merges into the fallback, keeping its other fields', withTempDir(({path}) => {
        writeText(path, '{"tokens":{"a":"ol');
        const fallback = {mcpOAuth: {server: 'tok'}, tokens: {a: 'old'}};
        const r = runSync(updateJsonCredentials(path, doc => ({...doc, tokens: {a: 'new'}}), {fallback, retryMs: 1}));
        assertEqual(r.ok, true);
        assertDeepEqual(JSON.parse(readText(path)), {mcpOAuth: {server: 'tok'}, tokens: {a: 'new'}});
    }));
    it('the disk wins over the fallback when it can be read', withTempDir(({path}) => {
        writeText(path, '{"fresh":1}');
        runSync(updateJsonCredentials(path, doc => ({...doc, x: 1}), {fallback: {old: 1}}));
        assertDeepEqual(JSON.parse(readText(path)), {fresh: 1, x: 1});
    }));
    it('an update answering null writes nothing and is superseded', withTempDir(({path}) => {
        writeText(path, '{"a":1}');
        assertDeepEqual(runSync(updateJsonCredentials(path, () => null)), {ok: true, superseded: true});
        assertEqual(readText(path), '{"a":1}');
    }));
    it('a write failure is kind io, never a throw', withTempDir(({dir}) => {
        const r = runSync(updateJsonCredentials(GLib.build_filenamev([dir, 'missing', 'c.json']), doc => doc));
        assertEqual(r.ok, false);
        assertEqual(r.kind, 'io');
    }));
    it('a failing update is kind io too', withTempDir(({path}) => {
        const r = runSync(updateJsonCredentials(path, () => {
            throw new Error('boom');
        }));
        assertEqual(r.kind, 'io');
        assertEqual(r.message, 'merge failed: boom');
    }));
});

describe('updateJsonCredentials through a symlink', () => {
    const NOFOLLOW = Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS;
    const join = (...parts) => GLib.build_filenamev(parts);
    const mkdir = path => GLib.mkdir_with_parents(path, 0o700);
    const isLink = path => Gio.File.new_for_path(path).query_file_type(NOFOLLOW, null) === Gio.FileType.SYMBOLIC_LINK;
    const save = (path, opts) => runSync(updateJsonCredentials(path, doc => ({...doc, t: 'new'}), opts));
    const tokenIn = path => JSON.parse(readText(path)).t;

    // home/creds.json is the path the CLI reads, store/ where the file lives.
    const withDirs = fn => withTempDirIn(fn, {setup: dir => {
        const home = join(dir, 'home');
        const store = join(dir, 'store');
        mkdir(home);
        mkdir(store);
        writeText(join(store, 'real.json'), '{"keep":1,"t":"old"}');
        return {home, store, path: join(home, 'creds.json'), real: join(store, 'real.json')};
    }});

    function assertNoTmp(...dirs) {
        assertEqual(dirs.flatMap(namesIn).some(n => n.includes('.tmp-')), false);
    }

    function assertFollowed({path, real, home, store}) {
        assertDeepEqual(save(path), {ok: true});
        assertEqual(isLink(path), true);
        assertDeepEqual(JSON.parse(readText(real)), {keep: 1, t: 'new'});
        assertEqual(modeOf(real), 0o600);
        assertNoTmp(home, store);
    }

    function assertReplaced({path, home, store}) {
        assertDeepEqual(save(path, {fallback: {}, retryMs: 1}), {ok: true});
        assertEqual(isLink(path), false);
        assertEqual(tokenIn(path), 'new');
        assertEqual(modeOf(path), 0o600);
        assertNoTmp(home, store);
    }

    it('an absolute link stays and its target is written', withDirs(t => {
        symlink(t.path, t.real);
        assertFollowed(t);
    }));
    it('a relative link too', withDirs(t => {
        symlink(t.path, '../store/real.json');
        assertFollowed(t);
    }));
    it('a chain of two links too', withDirs(t => {
        symlink(join(t.store, 'hop'), 'real.json');
        symlink(t.path, '../store/hop');
        assertFollowed(t);
    }));
    it('a link with no target in sight is replaced', withDirs(t => {
        symlink(t.path, 'nowhere.json');
        assertReplaced(t);
    }));
    it('a .. under a symlinked directory never writes another file', withDirs(t => {
        // conf -> store/deep: conf/creds.json -> ../real.json is store/real.json.
        const {dir, store} = t;
        mkdir(join(store, 'deep'));
        symlink(join(dir, 'conf'), 'store/deep');
        symlink(join(store, 'deep', 'creds.json'), '../real.json');
        writeText(join(dir, 'real.json'), '{"t":"another file"}');
        const path = join(dir, 'conf', 'creds.json');
        assertDeepEqual(save(path), {ok: true});
        assertEqual(tokenIn(path), 'new');
        assertEqual(tokenIn(join(dir, 'real.json')), 'another file');
    }));
    it('a target in a read-only directory falls back to replacing the link', withDirs(t => {
        symlink(t.path, t.real);
        chmod(t.store, 0o500);
        try {
            assertReplaced(t);
            assertEqual(tokenIn(t.real), 'old');
        } finally {
            chmod(t.store, 0o700);
        }
    }));
    it('fails as io only when neither place can be written', withDirs(t => {
        symlink(t.path, t.real);
        chmod(t.store, 0o500);
        chmod(t.home, 0o500);
        try {
            const r = save(t.path);
            assertEqual(r.ok, false);
            assertEqual(r.kind, 'io');
        } finally {
            chmod(t.home, 0o700);
            chmod(t.store, 0o700);
        }
    }));
});

system.exit(summary());
