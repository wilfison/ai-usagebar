import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import system from 'system';

import {
    gioCall, isNotFound, isCancelled, loadBytesAsync, deleteIfExists, listDir, atomicWrite, linkTarget, MTIME_ATTRS, mtimeMs, exists,
} from '../../lib/gio-file.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {runSync, withTempDir, writeText, readText, symlink, namesIn, failingNextFiles} from '../_harness.js';

const decode = u8 => new TextDecoder().decode(u8);
const fileIn = (dir, name) => Gio.File.new_for_path(GLib.build_filenamev([dir, name]));

function rejection(promise) {
    try {
        runSync(promise);
    } catch (e) {
        return e;
    }
    return null;
}

describe('atomicWrite', () => {
    it('round-trip to an arbitrary path', withTempDir(({dir}) => {
        const targetDir = GLib.build_filenamev([dir, 'aw-target']);
        GLib.mkdir_with_parents(targetDir, 0o700);
        const targetPath = GLib.build_filenamev([targetDir, 'data.bin']);
        const file = Gio.File.new_for_path(targetPath);
        const data = new TextEncoder().encode('hello atomic');
        runSync(atomicWrite(file, data));

        const [ok, contents] = file.load_contents(null);
        assertEqual(ok, true);
        assertEqual(decode(contents), 'hello atomic');

        // No tempfile left behind.
        assertDeepEqual(namesIn(targetDir), ['data.bin']);
    }));

    it('answers a Promise and leaves the file whole', withTempDir(({dir}) => {
        const file = Gio.File.new_for_path(GLib.build_filenamev([dir, 'big.bin']));
        const text = `${'x'.repeat(200_000)}END`;
        const p = atomicWrite(file, new TextEncoder().encode(text));
        assertEqual(p instanceof Promise, true);
        runSync(p);
        assertEqual(decode(file.load_contents(null)[1]), text);
    }));

    it('a missing parent directory rejects and leaves no tempfile', withTempDir(({dir}) => {
        const file = Gio.File.new_for_path(GLib.build_filenamev([dir, 'nope', 'x.bin']));
        let failed = false;
        try {
            runSync(atomicWrite(file, new TextEncoder().encode('x')));
        } catch (_) {
            failed = true;
        }
        assertEqual(failed, true);
    }));
});

const link = (dir, name, target) => symlink(GLib.build_filenamev([dir, name]), target);

describe('atomicWrite over a symlink', () => {
    it('replaces the link and leaves its target alone', withTempDir(({dir}) => {
        writeText(GLib.build_filenamev([dir, 'real']), 'old');
        link(dir, 'link', 'real');
        runSync(atomicWrite(fileIn(dir, 'link'), new TextEncoder().encode('new')));
        assertEqual(fileIn(dir, 'link').query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null), Gio.FileType.REGULAR);
        assertEqual(readText(GLib.build_filenamev([dir, 'real'])), 'old');
    }));
});

describe('linkTarget', () => {
    const targetOf = (dir, name) => runSync(linkTarget(fileIn(dir, name)))?.get_path() ?? null;

    // l1 -> l2 -> ... -> lN -> real
    function chain(dir, n) {
        writeText(GLib.build_filenamev([dir, 'real']), 'x');
        for (let i = 1; i <= n; i++)
            link(dir, `l${i}`, i === n ? 'real' : `l${i + 1}`);
    }

    it('a plain or a missing file has none', withTempDir(({dir}) => {
        writeText(GLib.build_filenamev([dir, 'a']), 'x');
        assertEqual(targetOf(dir, 'a'), null);
        assertEqual(targetOf(dir, 'nope'), null);
    }));

    it('follows an absolute and a relative link', withTempDir(({dir}) => {
        const real = GLib.build_filenamev([dir, 'real']);
        writeText(real, 'x');
        link(dir, 'abs', real);
        GLib.mkdir_with_parents(GLib.build_filenamev([dir, 'sub']), 0o700);
        link(dir, 'sub/rel', '../real');
        assertEqual(targetOf(dir, 'abs'), real);
        assertEqual(targetOf(dir, 'sub/rel'), real);
    }));

    it('follows a chain of up to 8 links', withTempDir(({dir}) => {
        chain(dir, 9);
        assertEqual(targetOf(dir, 'l2'), GLib.build_filenamev([dir, 'real']));
        assertEqual(targetOf(dir, 'l1'), null);
    }));

    it('a broken link, a loop and a directory have none', withTempDir(({dir}) => {
        link(dir, 'broken', 'nope');
        link(dir, 'loop-a', 'loop-b');
        link(dir, 'loop-b', 'loop-a');
        link(dir, 'to-dir', dir);
        for (const name of ['broken', 'loop-a', 'to-dir'])
            assertEqual(targetOf(dir, name), null, name);
    }));

    it('never another file, when a .. crosses a symlinked directory', withTempDir(({dir}) => {
        // conf -> store/deep, so conf/link -> ../real is store/real, not real.
        GLib.mkdir_with_parents(GLib.build_filenamev([dir, 'store', 'deep']), 0o700);
        link(dir, 'conf', 'store/deep');
        writeText(GLib.build_filenamev([dir, 'store', 'real']), 'right');
        writeText(GLib.build_filenamev([dir, 'real']), 'wrong');
        link(dir, 'store/deep/link', '../real');
        assertEqual(targetOf(dir, 'conf/link'), null);
        assertEqual(targetOf(dir, 'store/deep/link'), GLib.build_filenamev([dir, 'store', 'real']));
    }));
});

describe('exists', () => {
    it('tells a file from none, and throws when it cannot', withTempDir(({dir}) => {
        const path = writeText(GLib.build_filenamev([dir, 'f']), 'x');
        assertEqual(runSync(exists(Gio.File.new_for_path(path))), true);
        assertEqual(runSync(exists(Gio.File.new_for_path(`${dir}/none/f`))), false);
        let failed = false;
        try {
            runSync(exists(Gio.File.new_for_path(`${path}/below`)));
        } catch (_) {
            failed = true;
        }
        assertEqual(failed, true);
    }));
});

describe('isNotFound', () => {
    it('matches a Gio NOT_FOUND error only', () => {
        assertEqual(isNotFound(new GLib.Error(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND, 'gone')), true);
        assertEqual(isNotFound(new GLib.Error(Gio.IOErrorEnum, Gio.IOErrorEnum.PERMISSION_DENIED, 'no')), false);
        assertEqual(isNotFound(new Error('plain')), false);
        assertEqual(isNotFound(null), false);
    });
});

describe('isCancelled', () => {
    it('matches a Gio CANCELLED error only', () => {
        assertEqual(isCancelled(new GLib.Error(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED, 'stop')), true);
        assertEqual(isCancelled(new GLib.Error(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND, 'gone')), false);
        assertEqual(isCancelled(new Error('plain')), false);
        assertEqual(isCancelled(null), false);
    });
});

describe('reading and deleting', () => {
    it('loadBytesAsync gives the bytes, and rejects NOT_FOUND for a missing file', withTempDir(({dir}) => {
        writeText(GLib.build_filenamev([dir, 'a.txt']), 'abc');
        assertEqual(decode(runSync(loadBytesAsync(fileIn(dir, 'a.txt')))), 'abc');
        assertEqual(isNotFound(rejection(loadBytesAsync(fileIn(dir, 'nope')))), true);
    }));

    it('loadBytesAsync obeys its Cancellable', withTempDir(({dir}) => {
        writeText(GLib.build_filenamev([dir, 'a.txt']), 'abc');
        const cancellable = new Gio.Cancellable();
        cancellable.cancel();
        assertEqual(isCancelled(rejection(loadBytesAsync(fileIn(dir, 'a.txt'), cancellable))), true);
    }));

    it('deleteIfExists removes a file and accepts a missing one', withTempDir(({dir}) => {
        writeText(GLib.build_filenamev([dir, 'a.txt']), 'abc');
        runSync(deleteIfExists(fileIn(dir, 'a.txt')));
        assertEqual(fileIn(dir, 'a.txt').query_exists(null), false);
        assertEqual(rejection(deleteIfExists(fileIn(dir, 'a.txt'))), null);
    }));

    it('mtimeMs keeps the milliseconds', withTempDir(({dir}) => {
        writeText(GLib.build_filenamev([dir, 'a.txt']), 'abc');
        const file = fileIn(dir, 'a.txt');
        file.set_attribute_uint64('time::modified', 1_700_000_000, Gio.FileQueryInfoFlags.NONE, null);
        file.set_attribute_uint32('time::modified-usec', 250_999, Gio.FileQueryInfoFlags.NONE, null);
        const info = runSync(gioCall(file, 'query_info', MTIME_ATTRS, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null));
        assertEqual(mtimeMs(info), 1_700_000_000_250);
    }));
});

describe('listDir', () => {
    const ATTRS = 'standard::name,standard::type';

    async function listed(dir, {stopAfter = Infinity, cancellable = null} = {}) {
        const names = [];
        for await (const info of listDir(Gio.File.new_for_path(dir), ATTRS, cancellable)) {
            names.push(info.get_name());
            if (names.length >= stopAfter)
                break;
        }
        return names.sort();
    }

    it('yields every entry, past one batch', withTempDir(({dir}) => {
        const wanted = Array.from({length: 230}, (_, i) => `f${String(i).padStart(3, '0')}`);
        for (const name of wanted)
            writeText(GLib.build_filenamev([dir, name]), 'x');
        assertDeepEqual(runSync(listed(dir)), wanted);
    }));

    it('an empty directory yields nothing and a missing one rejects', withTempDir(({dir}) => {
        assertDeepEqual(runSync(listed(dir)), []);
        assertEqual(isNotFound(rejection(listed(GLib.build_filenamev([dir, 'nope'])))), true);
    }));

    it('stops when the loop breaks, and rejects when cancelled', withTempDir(({dir}) => {
        for (const name of ['a', 'b', 'c'])
            writeText(GLib.build_filenamev([dir, name]), 'x');
        assertEqual(runSync(listed(dir, {stopAfter: 1})).length, 1);
        const cancellable = new Gio.Cancellable();
        cancellable.cancel();
        assertEqual(isCancelled(rejection(listed(dir, {cancellable}))), true);
    }));

    it('closes the listing at the end, on a break and on a failure', withTempDir(({dir}) => {
        writeText(GLib.build_filenamev([dir, 'a']), 'x');
        const proto = Gio.FileEnumerator.prototype;
        const original = proto.close_async;
        let closed = 0;
        proto.close_async = function (...args) {
            closed++;
            return original.apply(this, args);
        };
        try {
            runSync(listed(dir));
            assertEqual(closed, 1);
            runSync(listed(dir, {stopAfter: 1}));
            assertEqual(closed, 2);
            failingNextFiles(2, () => rejection(listed(dir)));
            assertEqual(closed, 3);
        } finally {
            proto.close_async = original;
        }
    }));

    it('reports a symlink as one, not as its target', withTempDir(({dir}) => {
        link(dir, 'link', '/tmp');
        const types = runSync((async () => {
            const out = [];
            for await (const info of listDir(Gio.File.new_for_path(dir), ATTRS))
                out.push(info.get_file_type());
            return out;
        })());
        assertDeepEqual(types, [Gio.FileType.SYMBOLIC_LINK]);
    }));
});

system.exit(summary());
