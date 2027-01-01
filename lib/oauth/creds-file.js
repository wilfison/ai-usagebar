// The JSON credentials files both CLIs keep (~/.claude, ~/.codex): read as a
// top-level object, written back merged and atomically.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {atomicWrite, loadBytesAsync, isNotFound} from '../gio-file.js';
import {isObject, parseJsonObject} from '../json.js';

// Every failure throws with the login hint; a missing file has `code: 'ENOENT'`.
export async function readJsonCredentials(path, loginCommand) {
    const hint = `Run \`${loginCommand}\` to re-authenticate.`;
    let contents;
    try {
        contents = await loadBytesAsync(Gio.File.new_for_path(path));
    } catch (e) {
        if (!isNotFound(e))
            throw new Error(`could not read ${path}: ${e?.message ?? e}. ${hint}`, {cause: e});
        contents = null;
    }
    if (contents === null) {
        const err = new Error(`credentials file not found at ${path}. ${hint}`);
        err.code = 'ENOENT';
        throw err;
    }

    let raw;
    try {
        raw = JSON.parse(new TextDecoder().decode(contents));
    } catch (e) {
        throw new Error(`could not parse ${path}: ${e?.message ?? e}. ${hint}`, {cause: e});
    }
    if (!isObject(raw))
        throw new Error(`could not parse ${path}: top-level value is not an object. ${hint}`);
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

function sleep(ms) {
    return new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
}

// `update(doc)` runs on the file as it is on disk now, so a field the CLI
// wrote since the fetch read it survives; a null answer writes nothing
// (`{ok: true, superseded: true}`). A file that cannot be read is tried once
// more, then `fallback` (the object the fetch read) stands in for it, and
// without one nothing is written: merging into `{}` would erase every other
// field of the CLI's file. Never throws: `{ok}` or `{ok: false, kind: 'io', message}`.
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
        await atomicWrite(file, new TextEncoder().encode(JSON.stringify(merged, null, 2)));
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
