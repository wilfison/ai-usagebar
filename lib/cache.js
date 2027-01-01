import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {parseFetchError, serializeFetchError} from './fetch-error.js';
import {gioCall, isNotFound, loadBytesAsync, deleteIfExists, atomicWrite, MTIME_ATTRS, mtimeMs} from './gio-file.js';

const APP_DIR = 'ai-usagebar';
const PAYLOAD_NAME = 'usage.json';
// Written by older releases for scripts outside the shell; nothing reads them
// now, so they are removed rather than left with a frozen value.
const LEGACY_STALE_NAME = '.stale';
const LEGACY_MIRROR_NAME = 'active_vendor';
const ERROR_NAME = '.last_error';
const RETRY_NAME = '.retry_after';
// How far in the future a payload's mtime may be and still count as just
// written. Past it the clock went back, and the payload's age is unknown.
export const CLOCK_SLACK_MS = 60_000;

// The env is read on each call: get_user_cache_dir() keeps its first answer,
// and the tests point XDG_CACHE_HOME at a temp dir per case.
export function cacheRoot() {
    const xdg = GLib.getenv('XDG_CACHE_HOME');
    const base = xdg && xdg.length > 0 ? xdg : GLib.get_user_cache_dir();
    return GLib.build_filenamev([base, APP_DIR]);
}

function toBytes(input) {
    if (input instanceof Uint8Array)
        return input;
    if (typeof input === 'string')
        return new TextEncoder().encode(input);
    throw new TypeError('writePayload: bytes must be Uint8Array or string');
}

// The `active_vendor` mirror an older release kept at the cache root. Never rejects.
export async function removeLegacyMirror() {
    try {
        await deleteIfExists(Gio.File.new_for_path(cacheRoot()).get_child(LEGACY_MIRROR_NAME));
    } catch (e) {
        console.debug(`ai-usagebar: removing the old active_vendor mirror failed: ${e}`);
    }
}

export class Cache {
    constructor(vendor) {
        if (!vendor || typeof vendor !== 'string')
            throw new TypeError('Cache: vendor must be a non-empty string');
        this._vendor = vendor;
        this._dir = GLib.build_filenamev([cacheRoot(), vendor]);
    }

    get dir() {
        return this._dir;
    }

    get payloadPath() {
        return GLib.build_filenamev([this._dir, PAYLOAD_NAME]);
    }

    // Once per instance; `_put` re-creates it if it vanished since.
    ensureDir() {
        if (this._dirReady)
            return;
        const rc = GLib.mkdir_with_parents(this._dir, 0o700);
        if (rc !== 0)
            throw new Error(`Cache.ensureDir: mkdir_with_parents(${this._dir}) failed`);
        this._dirReady = true;
    }

    _file(name) {
        return Gio.File.new_for_path(GLib.build_filenamev([this._dir, name]));
    }

    // A missing file reads as null.
    async _readBytes(name) {
        try {
            return await loadBytesAsync(this._file(name));
        } catch (e) {
            if (isNotFound(e))
                return null;
            throw e;
        }
    }

    async _readText(name) {
        const contents = await this._readBytes(name);
        return contents === null ? null : new TextDecoder().decode(contents);
    }

    async _put(write) {
        this.ensureDir();
        try {
            await write();
        } catch (e) {
            if (!isNotFound(e))
                throw e;
            this._dirReady = false;
            this.ensureDir();
            await write();
        }
    }

    _writeText(name, text) {
        return this._put(() => atomicWrite(this._file(name), new TextEncoder().encode(text)));
    }

    _remove(name) {
        return deleteIfExists(this._file(name));
    }

    // Negative when the clock went back since the write. Null without a payload.
    async _rawAgeMs() {
        const f = this._file(PAYLOAD_NAME);
        try {
            const info = await gioCall(f, 'query_info', MTIME_ATTRS, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
                GLib.PRIORITY_DEFAULT, null);
            return Date.now() - mtimeMs(info);
        } catch (e) {
            if (isNotFound(e))
                return null;
            throw e;
        }
    }

    // Never negative, for display.
    async payloadAgeMs() {
        const age = await this._rawAgeMs();
        return age === null ? null : Math.max(0, age);
    }

    // A payload from the future is not fresh: it would stay "0 ms old", and
    // nothing would be fetched, until the clock caught up with it.
    async freshPayload(ttlMs) {
        const age = await this._rawAgeMs();
        if (age === null || age >= ttlMs || age < -CLOCK_SLACK_MS)
            return null;
        return this.maybePayload();
    }

    maybePayload() {
        return this._readBytes(PAYLOAD_NAME);
    }

    async writePayload(bytes) {
        await this._put(() => atomicWrite(this._file(PAYLOAD_NAME), toBytes(bytes)));
        await this._remove(LEGACY_STALE_NAME);
        await this.clearLastError();
    }

    async clearLastError() {
        await this._remove(ERROR_NAME);
        await this.clearRetryAfter();
    }

    // The FetchError behind the last failure (lib/fetch-error.js), as JSON.
    writeLastError(error) {
        return this._writeText(ERROR_NAME, serializeFetchError(error));
    }

    // Null when absent or not a FetchError (an older release's text format).
    async readLastError() {
        const text = await this._readText(ERROR_NAME);
        return text === null ? null : parseFetchError(text);
    }

    writeRetryAfter(untilMs, scope = null) {
        const secs = String(Math.ceil(untilMs / 1000));
        return this._writeText(RETRY_NAME, scope ? `${secs}\n${scope}` : secs);
    }

    // Epoch ms, or null for an absent or corrupt marker (corrupt = no backoff).
    // A backoff armed for another scope (a replaced key) does not apply, nor
    // one further than `maxMs` from `nowMs`: no backoff lasts longer, so it
    // was armed before the clock went back and would hold until it caught up.
    async readRetryAfter(scope = null, {nowMs, maxMs} = {}) {
        const text = await this._readText(RETRY_NAME);
        if (text === null)
            return null;
        const [first, armedFor = ''] = text.trim().split('\n');
        const secs = first.trim();
        if (!/^\d+$/.test(secs))
            return null;
        if (scope && armedFor.trim() && armedFor.trim() !== scope)
            return null;
        const until = Number(secs) * 1000;
        // The marker is stored in whole seconds, rounded up.
        return maxMs !== undefined && until > nowMs + maxMs + 1000 ? null : until;
    }

    clearRetryAfter() {
        return this._remove(RETRY_NAME);
    }

    // Any other sidecar, in its owner's format (the notification state, the
    // usage trend); a payload write keeps it. A missing file reads as null.
    readText(name) {
        return this._readText(name);
    }

    writeText(name, text) {
        return this._writeText(name, text);
    }
}
