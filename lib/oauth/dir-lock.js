// The lock protocol of npm's `proper-lockfile`, to share a file with a CLI that
// uses it: the lock of `target` is the directory `<target>.lock`, made by one
// mkdir, kept alive by moving its mtime and free to take once that is old.
// The holder knows its lock by the mtime it last set. Nothing is written
// inside: the CLI removes a stale lock with a plain rmdir.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {gioCall, isNotFound, listDir, mtimeMs, MTIME_ATTRS} from '../gio-file.js';

export const TIMINGS = Object.freeze({staleMs: 5000, heartbeatMs: 2000, pollMs: 250, timeoutMs: 20_000});

const NOFOLLOW = Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS;

export function sleep(ms, cancellable = null) {
    return new Promise(resolve => {
        if (cancellable?.is_cancelled()) {
            resolve();
            return;
        }
        let link = 0;
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            if (link !== 0)
                cancellable.disconnect(link);
            resolve();
            return GLib.SOURCE_REMOVE;
        });
        if (cancellable) {
            link = cancellable.connect(() => {
                GLib.Source.remove(id);
                resolve();
            });
        }
    });
}

// False when it exists already.
async function makeDir(dir) {
    try {
        await gioCall(dir, 'make_directory', GLib.PRIORITY_DEFAULT, null);
        return true;
    } catch (e) {
        if (e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
            return false;
        throw e;
    }
}

// A login file kept elsewhere may come with no CLI home at all.
async function makeDirs(dir) {
    try {
        await makeDir(dir);
    } catch (e) {
        const parent = dir.get_parent();
        if (!isNotFound(e) || parent === null)
            throw e;
        await makeDirs(parent);
        await makeDir(dir);
    }
}

// Null when the directory is gone.
async function readMtime(dir) {
    try {
        return mtimeMs(await gioCall(dir, 'query_info', MTIME_ATTRS, NOFOLLOW, GLib.PRIORITY_DEFAULT, null));
    } catch (e) {
        if (isNotFound(e))
            return null;
        throw e;
    }
}

// Best effort: whoever is left without the lock finds out at the next mkdir.
async function removeDir(dir) {
    const remove = file => gioCall(file, 'delete', GLib.PRIORITY_DEFAULT, null);
    try {
        // At once when empty: a listing first would leave time for another
        // holder to take the lock, and lose it here.
        await remove(dir);
    } catch (e) {
        if (!e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_EMPTY))
            return;
        try {
            // Upstream's lock holds marker files, left behind by a crash.
            for await (const info of listDir(dir, 'standard::name'))
                await remove(dir.get_child(info.get_name()));
            await remove(dir);
        } catch (_) { /* gone, or not ours to remove */ }
    }
}

async function touch(lock) {
    if (await readMtime(lock.dir) !== lock.stamp)
        return false;
    const now = Date.now();
    const info = new Gio.FileInfo();
    info.set_attribute_uint64('time::modified', Math.floor(now / 1000));
    info.set_attribute_uint32('time::modified-usec', (now % 1000) * 1000);
    await gioCall(lock.dir, 'set_attributes', info, NOFOLLOW, GLib.PRIORITY_DEFAULT, null);
    lock.stamp = await readMtime(lock.dir);
    return true;
}

async function heartbeat(lock, everyMs) {
    try {
        do
            await sleep(everyMs, lock.stop);
        while (!lock.stop.is_cancelled() && await touch(lock));
    } catch (_) { /* a lock that cannot be touched goes stale */ }
}

async function acquire(dir, {staleMs, pollMs, timeoutMs, cancellable}) {
    const deadline = GLib.get_monotonic_time() + timeoutMs * 1000;
    await makeDirs(dir.get_parent());
    while (!cancellable?.is_cancelled()) {
        if (await makeDir(dir))
            return {dir, stamp: await readMtime(dir), stop: new Gio.Cancellable()};
        const mtime = await readMtime(dir);
        if (mtime !== null && Date.now() - mtime > staleMs)
            await removeDir(dir);
        if (GLib.get_monotonic_time() >= deadline)
            return null;
        await sleep(pollMs, cancellable);
    }
    return null;
}

// Runs `fn` with the lock of `target` held and answers its value, or
// `busy()` when the lock was not won in time or the wait was cancelled.
// The directories above `target` are created when missing.
export async function withDirLock(target, fn, {busy, cancellable = null, ...timings}) {
    const opts = {...TIMINGS, ...timings, cancellable};
    const lock = await acquire(Gio.File.new_for_path(`${target}.lock`), opts);
    if (lock === null)
        return busy();
    const beating = heartbeat(lock, opts.heartbeatMs);
    try {
        return await fn();
    } finally {
        lock.stop.cancel();
        await beating;
        // A holder that stalled past `staleMs` may have lost it to another.
        if (await readMtime(lock.dir).catch(() => null) === lock.stamp)
            await removeDir(lock.dir);
    }
}
