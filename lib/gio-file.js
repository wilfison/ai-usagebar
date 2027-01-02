// Async file access: the Shell main loop never waits on the disk.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const LIST_BATCH = 100;
export const MTIME_ATTRS = 'time::modified,time::modified-usec';

// Calls a Gio `<method>_async` / `<method>_finish` pair as a Promise.
export function gioCall(obj, method, ...args) {
    return new Promise((resolve, reject) => {
        obj[`${method}_async`](...args, (o, res) => {
            try {
                resolve(o[`${method}_finish`](res));
            } catch (e) {
                reject(e);
            }
        });
    });
}

export function isNotFound(e) {
    return e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND) === true;
}

export function isCancelled(e) {
    return e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED) === true;
}

// The finish call throws NOT_FOUND, which callers handle via isNotFound().
export async function loadBytesAsync(file, cancellable = null) {
    const [ok, contents] = await gioCall(file, 'load_contents', cancellable);
    return ok ? contents : null;
}

// The entries of `dir` as Gio.FileInfos, a batch read at a time and never
// following a symlink. Leaving the loop early closes the listing.
export async function* listDir(dir, attributes, cancellable = null) {
    const en = await gioCall(dir, 'enumerate_children', attributes, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
        GLib.PRIORITY_LOW, cancellable);
    try {
        for (;;) {
            const infos = await gioCall(en, 'next_files', LIST_BATCH, GLib.PRIORITY_LOW, cancellable);
            if (infos.length === 0)
                return;
            yield* infos;
        }
    } finally {
        en.close_async(GLib.PRIORITY_LOW, null, null);
    }
}

// The modification time of an info queried with MTIME_ATTRS, in epoch ms.
export function mtimeMs(info) {
    return info.get_attribute_uint64('time::modified') * 1000 +
        Math.floor(info.get_attribute_uint32('time::modified-usec') / 1000);
}

export async function deleteIfExists(file) {
    try {
        await gioCall(file, 'delete', GLib.PRIORITY_DEFAULT, null);
    } catch (e) {
        if (!isNotFound(e))
            throw e;
    }
}

const MAX_LINK_HOPS = 8;

function queryInfo(file, attributes, flags, cancellable = null) {
    return gioCall(file, 'query_info', attributes, flags, GLib.PRIORITY_DEFAULT, cancellable);
}

// Whether there is a file at `file`, never opened. Any other failure than its
// absence throws.
export async function exists(file, cancellable = null) {
    try {
        await queryInfo(file, 'standard::type', Gio.FileQueryInfoFlags.NONE, cancellable);
        return true;
    } catch (e) {
        if (isNotFound(e))
            return false;
        throw e;
    }
}

// The regular file the symlink `link` ends at, or null when it is no symlink
// or that cannot be told for sure: a broken link, a loop, a target that is
// not a file. Gio resolves a `..` by text, which goes wrong under a symlinked
// directory, so the answer must be the very file the kernel finds (`id::file`).
// Never throws.
export async function linkTarget(link) {
    const lookup = file => queryInfo(file, 'standard::type,standard::symlink-target,id::file', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS);
    try {
        let file = link;
        let info = await lookup(file);
        let hops = 0;
        while (info.get_file_type() === Gio.FileType.SYMBOLIC_LINK && hops < MAX_LINK_HOPS) {
            file = file.get_parent().resolve_relative_path(info.get_symlink_target());
            info = await lookup(file);
            hops++;
        }
        if (hops === 0 || info.get_file_type() !== Gio.FileType.REGULAR)
            return null;
        const id = info.get_attribute_string('id::file');
        const real = await queryInfo(link, 'id::file', Gio.FileQueryInfoFlags.NONE);
        return id && id === real.get_attribute_string('id::file') ? file : null;
    } catch (_) {
        return null;
    }
}

// The bytes go to a private sibling tempfile, then a rename replaces the
// destination (a symlink there is replaced, not followed). GLib.Bytes, not a
// Uint8Array: the async write must own its buffer.
export async function atomicWrite(file, bytes) {
    const parent = file.get_parent();
    if (parent === null)
        throw new Error('atomicWrite: destination has no parent directory');
    const tmp = parent.get_child(`.${file.get_basename()}.tmp-${GLib.get_monotonic_time()}-${Math.floor(Math.random() * 1e9)}`);
    try {
        await new Promise((resolve, reject) => {
            tmp.replace_contents_bytes_async(new GLib.Bytes(bytes), null, false, Gio.FileCreateFlags.PRIVATE, null, (f, res) => {
                try {
                    resolve(f.replace_contents_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
        });
        await gioCall(tmp, 'move', file, Gio.FileCopyFlags.OVERWRITE | Gio.FileCopyFlags.NOFOLLOW_SYMLINKS,
            GLib.PRIORITY_DEFAULT, null, null);
    } catch (e) {
        await deleteIfExists(tmp).catch(() => { /* best-effort */ });
        throw e;
    }
}
