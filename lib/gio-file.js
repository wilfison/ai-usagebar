// Async file access: the Shell main loop never waits on the disk.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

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
