// Which Claude Code sessions are working and which wait on the user. A port
// of upstream src/context/activity.rs, Linux only. Claude Code keeps one
// `sessions/<pid>.json` per running interactive session and rewrites it when
// the status changes. The surface is undocumented, so a file that does not
// read as expected is skipped. Pure: lib/context/activity-scan.js does the IO.
import {isObject} from '../vendors/parse-common.js';

export const MAX_WALK_ENTRIES = 4096;
export const MAX_SESSION_READS = 256;
export const MAX_SESSION_BYTES = 8 * 1024;
const PLATFORM = 'linux';
const MAX_PID = 0xFFFFFFFF;
const STATUS = Object.freeze({busy: 'working', waiting: 'waiting'});

// The sessions directory sits beside the credentials file the quota is read
// from; a bare file name names no directory.
export function sessionsDirOf(credsPath) {
    const path = String(credsPath ?? '');
    const at = path.lastIndexOf('/');
    return at < 0 ? null : `${path.slice(0, at)}/sessions`;
}

// The pid a session file is named for, or null for any other name.
export function filePid(name) {
    // No leading zeros: `7.json` and `007.json` would count one process twice.
    const m = /^(0|[1-9]\d*)\.json$/u.exec(name);
    if (!m)
        return null;
    const pid = Number(m[1]);
    return pid <= MAX_PID ? pid : null;
}

// A field of another type reads as absent, as upstream does.
function str(v) {
    return typeof v === 'string' ? v : null;
}

// `{status: 'working'|'waiting', procStart}` for a session worth checking
// against its process, else null: another pid than the file name's, an SDK
// or print run, a file written on another system (its pid means nothing
// here), or a session that is idle.
export function parseSessionFile(text, pid) {
    let v;
    try {
        v = JSON.parse(text);
    } catch (_e) {
        return null;
    }
    if (!isObject(v) || v.pid !== pid)
        return null;
    const interactive = (str(v.kind) ?? 'interactive') === 'interactive' && !(str(v.entrypoint) ?? '').startsWith('sdk');
    const local = (str(v.pidDomain) ?? PLATFORM).split(':')[0] === PLATFORM;
    const status = Object.hasOwn(STATUS, str(v.status) ?? '') ? STATUS[v.status] : null;
    if (!interactive || !local || status === null)
        return null;
    return {status, procStart: str(v.procStart)};
}

// The state (field 3) and start time (field 22) of a /proc/<pid>/stat line.
// Counted from the last parenthesis: the command name may hold spaces and
// parentheses of its own.
export function statFields(stat) {
    const at = String(stat ?? '').lastIndexOf(')');
    if (at < 0)
        return null;
    const rest = stat.slice(at + 1).trim().split(/\s+/u);
    const state = rest[0];
    const startTime = rest[19];
    return state && startTime !== undefined ? {state, startTime} : null;
}

// The session file outlives a killed Claude Code, and the kernel hands its
// pid to another process: the start time Claude Code recorded tells them apart.
export function isRunning(stat, procStart) {
    const f = statFields(stat);
    if (f === null || f.state === 'Z' || f.state === 'X')
        return false;
    return procStart === null || procStart === f.startTime;
}

export function noActivity() {
    return {working: 0, waiting: 0};
}

export function sameActivity(a, b) {
    return a.working === b.working && a.waiting === b.waiting;
}

export function isIdle(activity) {
    return !activity || (activity.working === 0 && activity.waiting === 0);
}
