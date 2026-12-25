// The Gio, GLib and subprocess edges of the self-update, one object so the
// tests of lib/update-installer.js can swap them.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {atomicWrite, gioCall, isNotFound, listDir, loadBytesAsync, mtimeMs, MTIME_ATTRS} from './gio-file.js';
import {readLimited} from './http-stream.js';

export const TMP_PREFIX = 'ai-usagebar-update-';
const STALE_MS = 3600 * 1000;
const MAX_METADATA_BYTES = 64 * 1024;
const OUTPUT_CHARS = 500;

// Deletes `path` and what it holds, without following a symlink.
async function removeTree(path) {
    const file = Gio.File.new_for_path(path);
    let info;
    try {
        info = await gioCall(file, 'query_info', 'standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            GLib.PRIORITY_DEFAULT, null);
    } catch (e) {
        if (isNotFound(e))
            return;
        throw e;
    }
    if (info.get_file_type() === Gio.FileType.DIRECTORY) {
        const names = [];
        for await (const child of listDir(file, 'standard::name'))
            names.push(child.get_name());
        for (const name of names)
            await removeTree(GLib.build_filenamev([path, name]));
    }
    await gioCall(file, 'delete', GLib.PRIORITY_DEFAULT, null);
}

export const updateIo = {
    userExtensionsDir: () => GLib.build_filenamev([GLib.get_user_data_dir(), 'gnome-shell', 'extensions']),

    // True, false, or null when it could not be told.
    async isSymlink(path) {
        try {
            const info = await gioCall(Gio.File.new_for_path(path), 'query_info', 'standard::is-symlink',
                Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_DEFAULT, null);
            return info.get_is_symlink();
        } catch (_e) {
            return null;
        }
    },

    // False only when `path` surely is not there: a failed check counts as there.
    async exists(path) {
        try {
            await gioCall(Gio.File.new_for_path(path), 'query_info', 'standard::type',
                Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_DEFAULT, null);
            return true;
        } catch (e) {
            return !isNotFound(e);
        }
    },

    async readText(path) {
        try {
            return new TextDecoder().decode(await loadBytesAsync(Gio.File.new_for_path(path)));
        } catch (_e) {
            return null;
        }
    },

    sha256: bytes => GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, new GLib.Bytes(bytes)),

    // A deflate stream with no zlib header, as a zip holds it.
    inflateRaw(bytes) {
        const source = Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(bytes));
        const stream = Gio.ConverterInputStream.new(source,
            Gio.ZlibDecompressor.new(Gio.ZlibCompressorFormat.RAW));
        return readLimited(stream, MAX_METADATA_BYTES, null);
    },

    makeTmpDir: () => GLib.Dir.make_tmp(`${TMP_PREFIX}XXXXXX`),
    writeFile: (path, bytes) => atomicWrite(Gio.File.new_for_path(path), bytes),
    removeTree,
    findProgram: name => GLib.find_program_in_path(name),

    // `{status, output}`: no shell, stderr merged, the output cut short. It
    // takes no cancellable: an install stopped halfway would leave half an
    // extension on disk.
    run(argv) {
        return new Promise((resolve, reject) => {
            let proc;
            try {
                proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE);
            } catch (e) {
                reject(e);
                return;
            }
            proc.communicate_utf8_async(null, null, (p, res) => {
                try {
                    const [, stdout] = p.communicate_utf8_finish(res);
                    resolve({
                        status: p.get_if_exited() ? p.get_exit_status() : -1,
                        output: (stdout ?? '').slice(0, OUTPUT_CHARS),
                    });
                } catch (e) {
                    reject(e);
                }
            });
        });
    },

    // Our own leftovers of a crash, an hour old or more.
    async removeStale(now = Date.now()) {
        const tmp = GLib.get_tmp_dir();
        const uid = new Gio.Credentials().get_unix_user();
        const stale = [];
        for await (const info of listDir(Gio.File.new_for_path(tmp), `standard::name,unix::uid,${MTIME_ATTRS}`)) {
            if (info.get_name().startsWith(TMP_PREFIX) && info.get_attribute_uint32('unix::uid') === uid &&
                now - mtimeMs(info) >= STALE_MS)
                stale.push(info.get_name());
        }
        for (const name of stale)
            await removeTree(GLib.build_filenamev([tmp, name])).catch(() => { /* best-effort */ });
    },
};
