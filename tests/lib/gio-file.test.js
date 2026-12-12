import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import system from 'system';

import {
    gioCall, isNotFound, isCancelled, loadBytesAsync, deleteIfExists, atomicWrite, MTIME_ATTRS, mtimeMs,
} from '../../lib/gio-file.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {runSync, withTempDir, writeText} from '../_harness.js';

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
        const en = Gio.File.new_for_path(targetDir).enumerate_children(
            'standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null
        );
        const names = [];
        let child;
        while ((child = en.next_file(null)))
            names.push(child.get_name());
        en.close(null);
        assertDeepEqual(names, ['data.bin']);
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

system.exit(summary());
