// The JSON credentials files both CLIs keep (~/.claude, ~/.codex): read as a
// top-level object, written back merged and atomically.
import Gio from 'gi://Gio';

import {atomicWrite, linkTarget, loadBytesAsync, isNotFound} from '../gio-file.js';
import {CREDENTIALS_UNREADABLE, NOT_LOGGED_IN} from '../fetch-error.js';
import {isObject, parseJsonObject} from '../json.js';
import {sleep} from './dir-lock.js';

// An Error that says how to log in again, with the fields of its FetchError.
function loginError(message, loginCommand, fields, options) {
    return Object.assign(new Error(`${message}. Run \`${loginCommand}\` to re-authenticate.`, options), {loginCommand, ...fields});
}

// A login file that cannot be used. The reason is a `detail`: the system's
// words stay out of the journal.
export function unreadableLogin(path, loginCommand, e) {
    return loginError(`could not read the login at ${path}`, loginCommand,
        {code: CREDENTIALS_UNREADABLE, credsPath: path, detail: e?.message ?? String(e)}, {cause: e});
}

// Every failure throws with the login hint; a missing file is `not-logged-in`.
export async function readJsonCredentials(path, loginCommand) {
    let contents;
    try {
        contents = await loadBytesAsync(Gio.File.new_for_path(path));
    } catch (e) {
        if (!isNotFound(e))
            throw unreadableLogin(path, loginCommand, e);
        contents = null;
    }
    if (contents === null)
        throw loginError(`credentials file not found at ${path}`, loginCommand, {code: NOT_LOGGED_IN, credsPath: path});

    let raw;
    try {
        raw = JSON.parse(new TextDecoder().decode(contents));
    } catch (e) {
        throw unreadableLogin(path, loginCommand, e);
    }
    if (!isObject(raw))
        throw unreadableLogin(path, loginCommand, 'top-level value is not an object');
    return raw;
}

const RETRY_MS = 100;

// The file's top-level object, `{}` when there is no file, and null when it
// cannot be read as one (an I/O failure, or a CLI caught mid-write).
async function readObject(file) {
    try {
        const contents = await loadBytesAsync(file);
        return contents === null ? null : parseJsonObject(new TextDecoder().decode(contents));
    } catch (e) {
        return isNotFound(e) ? {} : null;
    }
}

// A file kept elsewhere through a symlink is written where it lives, so the
// link stays and no stale copy is left behind. By now the old refresh token is
// spent and this is the only copy of the new one: whenever the target is in
// doubt or cannot be written, the file replaces the link instead.
async function writeThroughLink(file, bytes) {
    const target = await linkTarget(file);
    if (target !== null) {
        try {
            await atomicWrite(target, bytes);
            return;
        } catch (_) {
            // Not writable there: replace the link below.
        }
    }
    await atomicWrite(file, bytes);
}

// `update(doc)` runs on the file as it is on disk now; a null answer writes
// nothing (`superseded`). A file that cannot be read is tried once more, then
// `fallback` stands in, and without one nothing is written: merging into `{}`
// would erase every other field of the CLI's file. Never throws.
export async function updateJsonCredentials(path, update, {fallback = null, retryMs = RETRY_MS} = {}) {
    const file = Gio.File.new_for_path(path);
    let doc = await readObject(file);
    if (doc === null) {
        await sleep(retryMs);
        doc = await readObject(file) ?? fallback;
    }
    if (doc === null)
        return {ok: false, kind: 'io', message: `could not read ${path} to merge into it`};
    let merged;
    try {
        merged = update(doc);
    } catch (e) {
        return {ok: false, kind: 'io', message: `merge failed: ${e?.message ?? e}`};
    }
    if (merged === null)
        return {ok: true, superseded: true};
    try {
        await writeThroughLink(file, new TextEncoder().encode(JSON.stringify(merged, null, 2)));
    } catch (e) {
        return {ok: false, kind: 'io', message: e?.message ?? String(e)};
    }
    return {ok: true};
}

// Whether the refresh token on disk is no longer the one a refresh spent: the
// CLI logged in or refreshed since, and its tokens are the ones to keep.
export function supersededBy(onDisk, spent) {
    return Boolean(spent) && typeof onDisk === 'string' && onDisk !== '' && onDisk !== spent;
}
