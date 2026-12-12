import Gio from 'gi://Gio';

import {isCancelled, isNotFound, listDir, loadBytesAsync} from '../gio-file.js';
import {
    filePid, parseSessionFile, isRunning, noActivity, MAX_WALK_ENTRIES, MAX_SESSION_READS, MAX_SESSION_BYTES,
} from './activity.js';

const ATTRS = 'standard::name,standard::type,standard::size';

// The text of a file, or null when it cannot be read or is over `maxBytes`.
// Only a cancellation rejects.
async function readText(file, cancellable, maxBytes = Infinity) {
    try {
        const contents = await loadBytesAsync(file, cancellable);
        return contents !== null && contents.length <= maxBytes ? new TextDecoder().decode(contents) : null;
    } catch (e) {
        if (isCancelled(e))
            throw e;
        return null;
    }
}

// The stat line of a process, or null when it is gone.
export function readProcStat(pid, cancellable = null) {
    return readText(Gio.File.new_for_path(`/proc/${pid}/stat`), cancellable);
}

// The session a directory entry records, when its process is still running.
async function liveSession(root, info, pid, readStat, cancellable) {
    if (info.get_size() > MAX_SESSION_BYTES)
        return null;
    const text = await readText(root.get_child(info.get_name()), cancellable, MAX_SESSION_BYTES);
    const session = text === null ? null : parseSessionFile(text, pid);
    return session && isRunning(await readStat(pid, cancellable), session.procStart) ? session : null;
}

// `{working, waiting}`: the live Claude Code sessions under `dir` by status.
// Read-only, never following a symlink; a missing directory is no activity,
// any other failure to list it rejects. `readStat(pid, cancellable)` is the process probe.
export async function scanActivity({dir, cancellable = null, readStat = readProcStat}) {
    const counts = noActivity();
    const root = Gio.File.new_for_path(dir);
    let seen = 0;
    let reads = 0;
    try {
        for await (const info of listDir(root, ATTRS, cancellable)) {
            if (++seen > MAX_WALK_ENTRIES || reads >= MAX_SESSION_READS)
                break;
            const pid = info.get_file_type() === Gio.FileType.REGULAR ? filePid(info.get_name()) : null;
            if (pid === null)
                continue;
            reads++;
            const session = await liveSession(root, info, pid, readStat, cancellable);
            if (session)
                counts[session.status]++;
        }
    } catch (e) {
        if (!isNotFound(e))
            throw e;
    }
    return counts;
}
