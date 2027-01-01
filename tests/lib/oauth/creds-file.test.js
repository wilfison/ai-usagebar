import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

import {readJsonCredentials, updateJsonCredentials, supersededBy} from '../../../lib/oauth/creds-file.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {runSync, readText, writeText, withTempDir as withTempDirIn} from '../../_harness.js';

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
    it('a missing file is ENOENT with the login hint', withTempDir(({path}) => {
        const e = readError(path);
        assertEqual(e.code, 'ENOENT');
        assertEqual(e.message, `credentials file not found at ${path}. Run \`login-cmd\` to re-authenticate.`);
    }));
    it('invalid JSON names the file and the hint', withTempDir(({path}) => {
        writeText(path, '{');
        const e = readError(path);
        assertEqual(e.message.startsWith(`could not parse ${path}: `), true);
        assertEqual(e.message.endsWith('Run `login-cmd` to re-authenticate.'), true);
    }));
    it('a non-object top level is refused', withTempDir(({path}) => {
        writeText(path, '[1]');
        assertEqual(readError(path).message, `could not parse ${path}: top-level value is not an object. Run \`login-cmd\` to re-authenticate.`);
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
    const link = (path, target) => Gio.File.new_for_path(path).make_symbolic_link(target, null);
    const isLink = path => Gio.File.new_for_path(path).query_file_type(NOFOLLOW, null) === Gio.FileType.SYMBOLIC_LINK;
    const modeOf = path => Gio.File.new_for_path(path).query_info('unix::mode', NOFOLLOW, null).get_attribute_uint32('unix::mode') & 0o777;
    const save = (path, opts) => runSync(updateJsonCredentials(path, doc => ({...doc, t: 'new'}), opts));
    const tokenIn = path => JSON.parse(readText(path)).t;

    function namesIn(dir) {
        const names = [];
        const en = Gio.File.new_for_path(dir).enumerate_children('standard::name', NOFOLLOW, null);
        for (let info = en.next_file(null); info !== null; info = en.next_file(null))
            names.push(info.get_name());
        en.close(null);
        return names.sort();
    }

    // home/creds.json is the path the CLI reads, store/ where the file lives.
    const withDirs = fn => withTempDirIn(fn, {setup: dir => {
        const home = join(dir, 'home');
        const store = join(dir, 'store');
        mkdir(home);
        mkdir(store);
        writeText(join(store, 'real.json'), '{"keep":1,"t":"old"}');
        return {home, store, path: join(home, 'creds.json'), real: join(store, 'real.json')};
    }});

    function assertFollowed({path, real, home, store}) {
        assertDeepEqual(save(path), {ok: true});
        assertEqual(isLink(path), true);
        assertDeepEqual(JSON.parse(readText(real)), {keep: 1, t: 'new'});
        assertEqual(modeOf(real), 0o600);
        assertEqual([...namesIn(home), ...namesIn(store)].some(n => n.includes('.tmp-')), false);
    }

    function assertReplaced({path, home, store}) {
        assertDeepEqual(save(path, {fallback: {}, retryMs: 1}), {ok: true});
        assertEqual(isLink(path), false);
        assertEqual(tokenIn(path), 'new');
        assertEqual(modeOf(path), 0o600);
        assertEqual([...namesIn(home), ...namesIn(store)].some(n => n.includes('.tmp-')), false);
    }

    it('an absolute link stays and its target is written', withDirs(t => {
        link(t.path, t.real);
        assertFollowed(t);
    }));
    it('a relative link too', withDirs(t => {
        link(t.path, '../store/real.json');
        assertFollowed(t);
    }));
    it('a chain of two links too', withDirs(t => {
        link(join(t.store, 'hop'), 'real.json');
        link(t.path, '../store/hop');
        assertFollowed(t);
    }));
    it('a chain of 8 is followed, one of 9 is replaced', withDirs(t => {
        for (let i = 2; i <= 9; i++)
            link(join(t.home, `l${i}`), i === 9 ? t.real : `l${i + 1}`);
        link(t.path, 'l3');
        assertFollowed(t);
        Gio.File.new_for_path(t.path).delete(null);
        link(t.path, 'l2');
        assertReplaced(t);
    }));
    it('a broken link and a loop are replaced', withDirs(t => {
        link(t.path, 'nowhere.json');
        assertReplaced(t);
        Gio.File.new_for_path(t.path).delete(null);
        link(join(t.home, 'other'), 'creds.json');
        link(t.path, 'other');
        assertReplaced(t);
    }));
    it('a link to a directory is replaced', withDirs(t => {
        link(t.path, t.store);
        assertReplaced(t);
    }));
    it('a .. under a symlinked directory never writes another file', withDirs(t => {
        // conf -> store/deep: conf/creds.json -> ../real.json is store/real.json.
        const {dir, store} = t;
        mkdir(join(store, 'deep'));
        link(join(dir, 'conf'), 'store/deep');
        link(join(store, 'deep', 'creds.json'), '../real.json');
        writeText(join(dir, 'real.json'), '{"t":"another file"}');
        const path = join(dir, 'conf', 'creds.json');
        assertDeepEqual(save(path), {ok: true});
        assertEqual(tokenIn(path), 'new');
        assertEqual(tokenIn(join(dir, 'real.json')), 'another file');
    }));
    it('a target in a read-only directory falls back to replacing the link', withDirs(t => {
        link(t.path, t.real);
        GLib.chmod(t.store, 0o500);
        try {
            assertReplaced(t);
            assertEqual(tokenIn(t.real), 'old');
        } finally {
            GLib.chmod(t.store, 0o700);
        }
    }));
    it('fails as io only when neither place can be written', withDirs(t => {
        link(t.path, t.real);
        GLib.chmod(t.store, 0o500);
        GLib.chmod(t.home, 0o500);
        try {
            const r = save(t.path);
            assertEqual(r.ok, false);
            assertEqual(r.kind, 'io');
        } finally {
            GLib.chmod(t.home, 0o700);
            GLib.chmod(t.store, 0o700);
        }
    }));
});

system.exit(summary());
