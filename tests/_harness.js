// Shared test fixtures: a main-loop promise runner, HTTP stubs, temp files
// and a throwaway XDG cache home.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {Cache} from '../lib/cache.js';
import {describe, it, assertEqual} from './_assert.js';

// The `it` harness is synchronous, so resolve promises against a main loop.
export function runSync(promise) {
    const loop = GLib.MainLoop.new(null, false);
    let value, err, rejected = false, done = false;
    Promise.resolve(promise).then(
        v => {
            value = v;
            done = true;
            loop.quit();
        },
        e => {
            err = e;
            rejected = true;
            done = true;
            loop.quit();
        }
    );
    if (!done)
        loop.run();
    // A falsy reason (`Promise.reject()`) is still a rejection.
    if (rejected)
        throw err;
    return value;
}

export function res(status, text) {
    return {status, headers: {}, bodyBytes: new TextEncoder().encode(text ?? ''), error: null};
}

export function resTransport(message = 'connection refused') {
    return {status: 0, headers: {}, bodyBytes: new Uint8Array(0), error: {kind: 'transport', message}};
}

// One response for every call, or a list walked in order whose last entry repeats.
export function httpStub(responses) {
    const seq = Array.isArray(responses) ? responses : [responses];
    const calls = [];
    const fn = opts => {
        const r = seq[Math.min(calls.length, seq.length - 1)];
        calls.push(opts);
        return Promise.resolve(r);
    };
    fn.calls = calls;
    return fn;
}

// Answers by request key (the url by default), so parallel requests may land in any order.
export function routeStub(routes, {key = opts => opts.url, fallback} = {}) {
    const calls = [];
    const fn = opts => {
        calls.push(opts);
        const r = routes[key(opts)] ?? fallback;
        return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    };
    fn.calls = calls;
    return fn;
}

export function rmRf(path) {
    const f = Gio.File.new_for_path(path);
    if (!f.query_exists(null))
        return;
    let info;
    try {
        info = f.query_info('standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    } catch (_) {
        return;
    }
    if (info.get_file_type() === Gio.FileType.DIRECTORY) {
        for (const name of namesIn(path))
            rmRf(GLib.build_filenamev([path, name]));
    }
    try {
        f.delete(null);
    } catch (_) {
        // best-effort
    }
}

export function chmod(path, mode) {
    Gio.File.new_for_path(path).set_attribute_uint32('unix::mode', mode, Gio.FileQueryInfoFlags.NONE, null);
}

export function modeOf(path) {
    return Gio.File.new_for_path(path).query_info('unix::mode', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
        .get_attribute_uint32('unix::mode') & 0o777;
}

export function symlink(path, target) {
    Gio.File.new_for_path(path).make_symbolic_link(target, null);
}

export function namesIn(dir) {
    const en = Gio.File.new_for_path(dir).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    const names = [];
    for (let info = en.next_file(null); info !== null; info = en.next_file(null))
        names.push(info.get_name());
    en.close(null);
    return names.sort();
}

export function readText(path) {
    const [, bytes] = Gio.File.new_for_path(path).load_contents(null);
    return new TextDecoder().decode(bytes);
}

// `private` creates the file 0600, like a credentials file.
export function writeText(path, text, {private: priv = false} = {}) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    const flags = priv ? Gio.FileCreateFlags.PRIVATE : Gio.FileCreateFlags.NONE;
    Gio.File.new_for_path(path).replace_contents(new TextEncoder().encode(text), null, false, flags, null);
    return path;
}

// Wraps a test body: `fn` gets `{dir, ...setup(dir)}` for a fresh temp dir,
// removed afterwards.
export function withTempDir(fn, {setup = () => ({})} = {}) {
    return () => {
        const dir = GLib.Dir.make_tmp('ai-usagebar-test-XXXXXX');
        try {
            return fn({dir, ...setup(dir)});
        } finally {
            rmRf(dir);
        }
    };
}

// Runs `fn` with the nth directory batch read failing as an I/O error would.
export function failingNextFiles(nth, fn) {
    const proto = Gio.FileEnumerator.prototype;
    const original = proto.next_files_finish;
    let calls = 0;
    proto.next_files_finish = function (res) {
        const infos = original.call(this, res);
        if (++calls === nth)
            throw new GLib.Error(Gio.IOErrorEnum, Gio.IOErrorEnum.FAILED, 'injected');
        return infos;
    };
    try {
        return fn();
    } finally {
        proto.next_files_finish = original;
    }
}

// Like withTempDir, with XDG_CACHE_HOME pointed at the dir for the body's
// duration; `cache` is that vendor's Cache (null without a vendor).
export function withCacheHome(vendor, fn, {setup = () => ({})} = {}) {
    return () => {
        const dir = GLib.Dir.make_tmp('ai-usagebar-test-XXXXXX');
        const prev = GLib.getenv('XDG_CACHE_HOME');
        GLib.setenv('XDG_CACHE_HOME', dir, true);
        try {
            return fn({cache: vendor ? new Cache(vendor) : null, dir, ...setup(dir)});
        } finally {
            if (prev !== null && prev !== undefined)
                GLib.setenv('XDG_CACHE_HOME', prev, true);
            else
                GLib.unsetenv('XDG_CACHE_HOME');
            rmRf(dir);
        }
    };
}

// A cache that keeps everything in memory and logs every write, for the
// pure fetch helpers; a `.last_error` write logs `['lastError', error]`.
export function memCache({fresh = null, payload = null, ageMs = 0, lastError = null, retryAfter = null} = {}) {
    const log = [];
    return {
        log,
        dir: '/mem',
        freshPayload: ttl => {
            log.push(['fresh?', ttl]);
            return fresh;
        },
        maybePayload: () => payload,
        payloadAgeMs: () => ageMs,
        readLastError: () => lastError,
        readRetryAfter: () => retryAfter,
        writeLastError: error => log.push(['lastError', error]),
        writeRetryAfter: (untilMs, scope = null) => log.push(['retryAfter', untilMs, scope]),
        clearLastError: () => log.push(['clearLastError']),
        writePayload: bytes => log.push(['payload', bytes]),
    };
}

export function retryArmed(cache) {
    return Gio.File.new_for_path(GLib.build_filenamev([cache.dir, '.retry_after'])).query_exists(null);
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// Unpadded base64url of the UTF-8 bytes of `str`.
export function b64url(str) {
    const bytes = new TextEncoder().encode(str);
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
        out += B64URL[b0 >> 2];
        out += B64URL[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)];
        if (b1 === undefined)
            break;
        out += B64URL[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)];
        if (b2 === undefined)
            break;
        out += B64URL[b2 & 63];
    }
    return out;
}

export function fakeJwt(claims) {
    return `${b64url(JSON.stringify({alg: 'none'}))}.${b64url(JSON.stringify(claims))}.sig`;
}

export function backdate(cache, secs) {
    const f = Gio.File.new_for_path(cache.payloadPath);
    f.set_attribute_uint64('time::modified', Math.floor(Date.now() / 1000) - secs, Gio.FileQueryInfoFlags.NONE, null);
    f.set_attribute_uint32('time::modified-usec', 0, Gio.FileQueryInfoFlags.NONE, null);
}

const SCHEMA_ID = 'org.gnome.shell.extensions.ai-usagebar';

// The extension's schema, compiled from this checkout's schemas/ (`make test`
// runs `make schemas` first).
export function extensionSchema() {
    const tests = GLib.path_get_dirname(import.meta.url.replace(/^file:\/\//u, ''));
    const source = Gio.SettingsSchemaSource.new_from_directory(
        GLib.build_filenamev([GLib.path_get_dirname(tests), 'schemas']), Gio.SettingsSchemaSource.get_default(), false);
    return source.lookup(SCHEMA_ID, false);
}

// Timers the test fires by kind; `live` holds the ones not removed.
export function fakeTimers() {
    let next = 1;
    const live = new Map();
    const add = kind => (secs, fn) => {
        const id = next++;
        live.set(id, kind === 'idle' ? {kind, fn: secs} : {kind, secs, fn});
        return id;
    };
    return {
        live,
        seconds: add('seconds'),
        millis: add('millis'),
        idle: add('idle'),
        remove: id => live.delete(id),
        fire(kind = 'seconds') {
            for (const [id, t] of [...live]) {
                if (t.kind === kind && !t.fn())
                    live.delete(id);
            }
        },
        of: kind => [...live.values()].filter(t => t.kind === kind),
    };
}

// Settings on a memory backend of their own, so nothing reaches the user's
// dconf and each call starts from the defaults; `overrides` maps keys to
// plain values, typed from the schema.
export function testSettings(overrides = {}) {
    const schema = extensionSchema();
    const settings = Gio.Settings.new_full(schema, Gio.memory_settings_backend_new(), null);
    for (const [key, value] of Object.entries(overrides))
        settings.set_value(key, new GLib.Variant(schema.get_key(key).get_value_type().dup_string(), value));
    return settings;
}

// The setting with the login file of each vendor that takes one.
export const LOGIN_PATH_KEYS = Object.freeze({
    anthropic: 'anthropic-credentials-path', openai: 'openai-codex-auth-path', kimi: 'kimi-credentials-path',
});

// The cases every account-bound vendor shares: a replaced key (or account) never shows the
// old key's reading, fresh or stale, nor inherits its 429 backoff, while the
// same key keeps both. `seed(key)` is a cache payload of that key; `fetch(cache,
// http, key, dir)` runs the vendor (`dir`: a temp dir for credentials);
// `live()` answers a successful fetch.
export function describeKeyBoundCache(vendor, {seed, fetch, live}) {
    const withTemp = fn => withCacheHome(vendor, fn);
    const fail = status => httpStub(res(status, '{}'));
    describe(`fetchSnapshot (${vendor}): the cache is bound to the key`, () => {
        it('a replaced key inside the TTL is fetched, not served the old reading', withTemp(({cache, dir}) => {
            runSync(cache.writePayload(seed('old-key')));
            const http = live();
            const r = runSync(fetch(cache, http, 'new-key', dir));
            assertEqual(http.calls.length > 0, true);
            assertEqual(r.ok, true);
            assertEqual(r.stale, false);
            assertEqual(new TextDecoder().decode(runSync(cache.maybePayload())).includes('new-key'), false);
        }));

        it('a refused replaced key shows the error, never the old reading', withTemp(({cache, dir}) => {
            runSync(cache.writePayload(seed('old-key')));
            backdate(cache, 120);
            for (const status of [401, 500]) {
                const r = runSync(fetch(cache, fail(status), 'new-key', dir));
                assertEqual(r.ok, false, `HTTP ${status}`);
            }
        }));

        it('the same key inside the TTL is served from the cache', withTemp(({cache, dir}) => {
            runSync(cache.writePayload(seed('k')));
            const http = live();
            const r = runSync(fetch(cache, http, 'k', dir));
            assertEqual(http.calls.length, 0);
            assertEqual(r.ok, true);
            assertEqual(r.stale, false);
        }));

        it('the same key still falls back to its reading, marked stale', withTemp(({cache, dir}) => {
            runSync(cache.writePayload(seed('k')));
            backdate(cache, 120);
            const r = runSync(fetch(cache, fail(500), 'k', dir));
            assertEqual(r.ok, true);
            assertEqual(r.stale, true);
        }));

        it('a 429 holds back that key only', withTemp(({cache, dir}) => {
            runSync(cache.writePayload(seed('old-key')));
            backdate(cache, 120);
            runSync(fetch(cache, fail(429), 'old-key', dir));
            const held = live();
            const again = runSync(fetch(cache, held, 'old-key', dir));
            assertEqual(held.calls.length, 0);
            assertEqual(again.stale, true);
            const http = live();
            const r = runSync(fetch(cache, http, 'new-key', dir));
            assertEqual(http.calls.length > 0, true);
            assertEqual(r.ok, true);
            assertEqual(r.stale, false);
        }));
    });
}

// A keyring in memory, with SecretStore's API: `state` is 'ok', 'locked' or
// 'unavailable' (and may change mid-test); `values` the stored secrets;
// `calls` every store and clear, as [method, key].
export function memSecretStore({state = 'ok', values = {}} = {}) {
    const m = new Map(Object.entries(values));
    const s = {
        state,
        values: m,
        calls: [],
        failStore: new Set(),
        status: async () => s.state,
        lookup: async key => {
            if (s.state === 'unavailable')
                return {state: 'unavailable'};
            if (!m.has(key))
                return {state: 'missing'};
            return s.state === 'locked' ? {state: 'locked'} : {state: 'ok', value: m.get(key)};
        },
        store: async (key, value) => {
            s.calls.push(['store', key]);
            if (s.state !== 'ok' || s.failStore.has(key))
                return false;
            m.set(key, value);
            return true;
        },
        clear: async key => {
            s.calls.push(['clear', key]);
            if (s.state !== 'ok')
                return false;
            m.delete(key);
            return true;
        },
        destroy() {},
    };
    return s;
}
