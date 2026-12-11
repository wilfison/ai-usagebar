import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {call, isCancelled} from './scan.js';
import {filePid, parseSessionFile, isRunning, MAX_WALK_ENTRIES, MAX_SESSION_READS, MAX_SESSION_BYTES} from './activity.js';

const BATCH = 100;
const ATTRS = 'standard::name,standard::type,standard::is-symlink,standard::size';

// The stat line of a process, or null when it is gone.
export async function readProcStat(pid, cancellable = null) {
    try {
        const [ok, contents] = await call(Gio.File.new_for_path(`/proc/${pid}/stat`), 'load_contents', cancellable);
        return ok ? new TextDecoder().decode(contents) : null;
    } catch (e) {
        if (isCancelled(e))
            throw e;
        return null;
    }
}

async function readSession(file, cancellable) {
    const [ok, contents] = await call(file, 'load_contents', cancellable);
    if (!ok || contents.length > MAX_SESSION_BYTES)
        return null;
    return new TextDecoder().decode(contents);
}

// `{working, waiting}`: the live Claude Code sessions under `dir` by status.
// Read-only, never following a symlink; a missing directory is no activity
// and only a cancellation rejects. `readStat(pid, cancellable)` is the process probe.
export async function scanActivity({dir, cancellable = null, readStat = readProcStat}) {
    const counts = {working: 0, waiting: 0};
    const root = Gio.File.new_for_path(dir);
    let en;
    try {
        en = await call(root, 'enumerate_children', ATTRS, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_LOW, cancellable);
    } catch (e) {
        if (isCancelled(e))
            throw e;
        return counts;
    }
    let seen = 0;
    let reads = 0;
    try {
        while (seen < MAX_WALK_ENTRIES && reads < MAX_SESSION_READS) {
            const infos = await call(en, 'next_files', BATCH, GLib.PRIORITY_LOW, cancellable);
            if (infos.length === 0)
                break;
            for (const info of infos) {
                if (++seen > MAX_WALK_ENTRIES || reads >= MAX_SESSION_READS)
                    break;
                const pid = filePid(info.get_name());
                if (pid === null || info.get_is_symlink() || info.get_file_type() !== Gio.FileType.REGULAR)
                    continue;
                reads++;
                if (info.get_size() > MAX_SESSION_BYTES)
                    continue;
                let text;
                try {
                    text = await readSession(root.get_child(info.get_name()), cancellable);
                } catch (e) {
                    if (isCancelled(e))
                        throw e;
                    continue;
                }
                const session = text === null ? null : parseSessionFile(text, pid);
                if (session && isRunning(await readStat(pid, cancellable), session.procStart))
                    counts[session.status]++;
            }
        }
    } finally {
        en.close_async(GLib.PRIORITY_LOW, null, null);
    }
    return counts;
}
