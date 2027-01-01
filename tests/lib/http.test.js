import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import system from 'system';

import {request, getSession, disposeSession, setUserAgent, _debug, DEFAULT_MAX_BYTES} from '../../lib/http.js';
import {startServer, startRawServer} from '../_http-server.js';
import {describe, it, assertEqual, assertDeepEqual, assertThrows, summary} from '../_assert.js';

function runSync(promiseOrThunk) {
    const loop = GLib.MainLoop.new(null, false);
    let value, err, done = false;
    Promise.resolve()
        .then(() => typeof promiseOrThunk === 'function' ? promiseOrThunk() : promiseOrThunk)
        .then(v => { value = v; done = true; loop.quit(); },
            e => { err = e; done = true; loop.quit(); });
    if (!done)
        loop.run();
    if (err)
        throw err;
    return value;
}

function gzip(u8) {
    const out = Gio.MemoryOutputStream.new_resizable();
    const packer = new Gio.ConverterOutputStream({
        base_stream: out,
        converter: new Gio.ZlibCompressor({format: Gio.ZlibCompressorFormat.GZIP}),
    });
    packer.write_all(u8, null);
    packer.close(null);
    return out.steal_as_bytes().toArray();
}

function decode(u8) {
    return new TextDecoder().decode(u8);
}

function withServer(handler, fn) {
    return () => {
        const {url, stop} = runSync(startServer(handler));
        try {
            fn(url);
        } finally {
            stop();
        }
    };
}

describe('http.request', () => {
    it('GET 200 round-trip', withServer(
        () => ({status: 200, headers: {'content-type': 'application/json'}, body: '{"ok":true}'}),
        (url) => {
            const res = runSync(request({url, timeoutMs: 1000}));
            assertEqual(res.status, 200);
            assertEqual(decode(res.bodyBytes), '{"ok":true}');
            assertEqual(res.error, null);
            const ct = res.headers['content-type'] ?? '';
            if (!ct.includes('application/json'))
                throw new Error(`expected content-type to include application/json, got ${ct}`);
        }
    ));

    it('POST with JSON body + Authorization header', () => {
        let captured = null;
        const {url, stop} = runSync(startServer((req) => {
            captured = req;
            return {status: 200, body: 'ok'};
        }));
        try {
            const res = runSync(request({
                method: 'POST',
                url,
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer abc',
                    'User-Agent': 'test-agent/9.9',
                },
                body: '{"hello":"world"}',
                timeoutMs: 1000,
            }));
            assertEqual(res.status, 200);
            assertEqual(captured.method, 'POST');
            assertEqual(decode(captured.bodyBytes), '{"hello":"world"}');
            assertEqual(captured.headers['authorization'], 'Bearer abc');
            assertEqual(captured.headers['user-agent'], 'test-agent/9.9');
            assertEqual(captured.headers['content-type'], 'application/json');
        } finally {
            stop();
        }
    });

    it('HTTP 4xx is not an error', withServer(
        () => ({status: 404, body: 'gone'}),
        (url) => {
            const res = runSync(request({url, timeoutMs: 1000}));
            assertEqual(res.status, 404);
            assertEqual(decode(res.bodyBytes), 'gone');
            assertEqual(res.error, null);
        }
    ));

    it('HTTP 429, outside the Soup.Status enum, still resolves', withServer(
        () => ({status: 429, body: 'slow down'}),
        (url) => {
            const res = runSync(request({url, timeoutMs: 1000}));
            assertEqual(res.status, 429);
            assertEqual(res.error, null);
        }
    ));

    it('HTTP 5xx is not an error', withServer(
        () => ({status: 500, body: 'boom'}),
        (url) => {
            const res = runSync(request({url, timeoutMs: 1000}));
            assertEqual(res.status, 500);
            assertEqual(decode(res.bodyBytes), 'boom');
            assertEqual(res.error, null);
        }
    ));

    it('Timeout resolves with kind=timeout', withServer(
        () => ({status: 200, body: 'late', delayMs: 2000}),
        (url) => {
            const t0 = GLib.get_monotonic_time();
            const res = runSync(request({url, timeoutMs: 50}));
            const elapsedMs = (GLib.get_monotonic_time() - t0) / 1000;
            assertEqual(res.error?.kind, 'timeout');
            if (elapsedMs > 1000)
                throw new Error(`timeout took ${elapsedMs}ms, expected <1000ms`);
        }
    ));

    it('Cancellation by caller', withServer(
        () => ({status: 200, body: 'late', delayMs: 2000}),
        (url) => {
            const cancellable = new Gio.Cancellable();
            const p = request({url, timeoutMs: 5000, cancellable});
            cancellable.cancel();
            const res = runSync(p);
            assertEqual(res.error?.kind, 'cancelled');
        }
    ));

    it('Transport failure on closed port', () => {
        const res = runSync(request({url: 'http://127.0.0.1:1', timeoutMs: 2000}));
        assertEqual(res.error?.kind, 'transport');
        if (!res.error.message || res.error.message.length === 0)
            throw new Error('expected non-empty transport error message');
    });

    it('Session reuse: two requests share one session', withServer(
        () => ({status: 200, body: 'ok'}),
        (url) => {
            runSync(request({url, timeoutMs: 1000}));
            const s1 = getSession();
            runSync(request({url, timeoutMs: 1000}));
            const s2 = getSession();
            if (s1 !== s2)
                throw new Error('expected identical session across requests');
        }
    ));

    it('Session disposal: subsequent request constructs a new session', withServer(
        () => ({status: 200, body: 'ok'}),
        (url) => {
            runSync(request({url, timeoutMs: 1000}));
            const s1 = getSession();
            disposeSession();
            runSync(request({url, timeoutMs: 1000}));
            const s2 = getSession();
            if (s1 === s2)
                throw new Error('expected a fresh session after disposeSession');
        }
    ));

    it('the default User-Agent carries the version set at enable', () => {
        const agents = [];
        const {url, stop} = runSync(startServer((req) => {
            agents.push(req.headers['user-agent']);
            return {status: 200, body: 'ok'};
        }));
        try {
            setUserAgent('ai-usagebar/9.9.9');
            runSync(request({url, timeoutMs: 1000}));
            runSync(request({url, headers: {'User-Agent': 'own/1'}, timeoutMs: 1000}));
            disposeSession();
            runSync(request({url, timeoutMs: 1000}));
            assertDeepEqual(agents, ['ai-usagebar/9.9.9', 'own/1', 'ai-usagebar/9.9.9']);
        } finally {
            stop();
        }
    });

    it('Timeout source cleanup on success (no leaked GLib.Sources)', withServer(
        () => ({status: 200, body: 'ok'}),
        (url) => {
            const before = _debug().activeTimeouts;
            for (let i = 0; i < 50; i++) {
                const res = runSync(request({url, timeoutMs: 5000}));
                assertEqual(res.status, 200);
            }
            const after = _debug().activeTimeouts;
            assertEqual(after, before, 'no leftover timeout sources');
            assertEqual(_debug().pendingCancellables, 0, 'no leftover cancellables');
        }
    ));
});

describe('http.request: redirects', () => {
    // Every request the server saw, as "METHOD path body".
    function recorded(answer, fn) {
        return () => {
            const seen = [];
            withServer(req => {
                seen.push(`${req.method} ${req.path} ${decode(req.bodyBytes)}`.trim());
                return answer(req);
            }, url => fn(url, seen))();
        };
    }
    const to = (status, location) => ({status, headers: {location}});

    it('follows a relative one with the same method and body', recorded(
        req => (req.path === '/a' ? to(307, '/b') : {status: 200, body: 'done'}),
        (url, seen) => {
            const res = runSync(request({method: 'POST', url: `${url}/a`, body: 'x', timeoutMs: 1000}));
            assertEqual(res.status, 200);
            assertEqual(decode(res.bodyBytes), 'done');
            assertDeepEqual(seen, ['POST /a x', 'POST /b x']);
        }
    ));

    it('requests the escaped path and query as the server sent them', () => {
        const seen = [];
        withServer(req => {
            seen.push(req.target);
            return req.path === '/a' ? to(302, '/a%2Fb?x=1%262') : {status: 200};
        }, url => runSync(request({url: `${url}/a`, timeoutMs: 1000})))();
        assertDeepEqual(seen, ['/a', '/a%2Fb?x=1%262']);
    });

    it('a 303 becomes a GET without a body', recorded(
        req => (req.path === '/a' ? to(303, '/b') : {status: 200}),
        (url, seen) => {
            runSync(request({method: 'POST', url: `${url}/a`, body: 'x', timeoutMs: 1000}));
            assertDeepEqual(seen, ['POST /a x', 'GET /b']);
        }
    ));

    it('never leaves the origin: the credential stays, the 3xx is the answer', () => {
        const other = [];
        withServer(req => {
            other.push(req.path);
            return {status: 200};
        }, otherUrl => {
            withServer(() => to(302, `${otherUrl}/steal`), url => {
                const res = runSync(request({url, headers: {Authorization: 'Bearer t'}, timeoutMs: 1000}));
                assertEqual(res.status, 302);
                assertEqual(res.error, null);
            })();
        })();
        assertDeepEqual(other, []);
    });

    it('a redirect without a usable Location is the answer', recorded(
        () => ({status: 302}),
        (url, seen) => {
            assertEqual(runSync(request({url: `${url}/a`, timeoutMs: 1000})).status, 302);
            assertEqual(seen.length, 1);
        }
    ));

    it('stops after ten hops', recorded(
        () => to(302, '/again'),
        (url, seen) => {
            assertEqual(runSync(request({url: `${url}/a`, timeoutMs: 2000})).status, 302);
            assertEqual(seen.length, 11);
        }
    ));

    it('one timeout covers the whole chain, and nothing is left behind', recorded(
        () => ({...to(302, '/again'), delayMs: 60}),
        url => {
            const res = runSync(request({url: `${url}/a`, timeoutMs: 150}));
            assertEqual(res.error?.kind, 'timeout');
            assertEqual(_debug().activeTimeouts, 0);
            assertEqual(_debug().pendingCancellables, 0);
        }
    ));
});

describe('http.request: a body cut short', () => {
    const cutShort = status => `HTTP/1.1 ${status}\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{"err`;

    function fetchFrom(raw) {
        const {url, stop} = startRawServer(raw);
        try {
            return runSync(request({url, timeoutMs: 2000}));
        } finally {
            stop();
        }
    }

    it('an error status is kept, with an empty body', () => {
        const res = fetchFrom(cutShort('429 Too Many Requests'));
        assertEqual(res.status, 429);
        assertEqual(res.error, null);
        assertEqual(res.bodyBytes.length, 0);
        assertEqual(res.headers['content-type'], 'application/json');
    });

    it('a 2xx is a transport failure: its payload is needed', () => {
        const res = fetchFrom(cutShort('200 OK'));
        assertEqual(res.status, 0);
        assertEqual(res.error.kind, 'transport');
    });
});

describe('http.request: bad input and dispose', () => {
    it('throws at once on a request that cannot be built', () => {
        for (const opts of [undefined, {}, {url: 5}, {url: 'http://x', headers: ['a']}, {url: 'http://x', body: {}}])
            assertThrows(() => request(opts));
        assertEqual(_debug().pendingCancellables, 0);
    });

    it('an invalid URL is a transport failure', () => {
        const res = runSync(request({url: 'not a url', timeoutMs: 1000}));
        assertEqual(res.status, 0);
        assertEqual(res.error.kind, 'transport');
        assertEqual(res.error.message.startsWith('invalid URL'), true, res.error.message);
        assertEqual(_debug().activeTimeouts, 0);
    });

    it('an already cancelled caller is answered without a request', () => {
        const c = new Gio.Cancellable();
        c.cancel();
        disposeSession();
        for (const finishOnceSent of [false, true])
            assertEqual(runSync(request({url: 'http://127.0.0.1:1/', cancellable: c, timeoutMs: 1000, finishOnceSent})).error.kind, 'cancelled');
        assertEqual(_debug().sessionExists, false, 'no session is opened for it');
    });

    it('disposing the session cancels what is in flight', withServer(
        () => ({status: 200, delayMs: 300}),
        url => {
            // Removing a source twice is only a GLib-CRITICAL on stderr.
            const remove = GLib.Source.remove;
            const removed = [];
            GLib.Source.remove = id => {
                removed.push(id);
                return remove(id);
            };
            let res;
            try {
                res = runSync(() => {
                    const pending = request({url, timeoutMs: 2000});
                    disposeSession();
                    return pending;
                });
            } finally {
                GLib.Source.remove = remove;
            }
            assertEqual(res.error.kind, 'cancelled');
            assertEqual(removed.length, 1);
            assertDeepEqual(_debug(), {activeTimeouts: 0, pendingCancellables: 0, finishing: 0, sessionExists: false});
        }
    ));
});

describe('http.request: finishOnceSent', () => {
    const IDLE = {activeTimeouts: 0, pendingCancellables: 0, finishing: 0, sessionExists: false};

    it('its answer survives the caller cancelling and the session being disposed', withServer(
        () => ({status: 200, body: 'rotated', delayMs: 100}),
        url => {
            disposeSession();
            const cancellable = new Gio.Cancellable();
            const res = runSync(() => {
                const pending = request({url, timeoutMs: 2000, cancellable, finishOnceSent: true});
                cancellable.cancel();
                disposeSession();
                assertEqual(_debug().finishing, 1);
                return pending;
            });
            assertEqual(res.error, null);
            assertEqual(decode(res.bodyBytes), 'rotated');
            assertDeepEqual(_debug(), IDLE);
        }
    ));

    it('its timeout still ends it', withServer(
        () => ({status: 200, delayMs: 2000}),
        url => {
            assertEqual(runSync(request({url, timeoutMs: 50, finishOnceSent: true})).error.kind, 'timeout');
            assertDeepEqual(_debug(), IDLE);
        }
    ));

    it('is refused without a timeout', () =>
        assertThrows(() => request({url: 'http://127.0.0.1:1/', timeoutMs: 0, finishOnceSent: true})));
});

describe('http.request: redirectHosts', () => {
    function throwsTypeError(opts, label) {
        let err = null;
        try {
            request(opts);
        } catch (e) {
            err = e;
        }
        assertEqual(err instanceof TypeError, true, label);
    }

    const hosts = ['release-assets.example.com'];
    it('refuses caller headers, another method or a body', () => {
        throwsTypeError({url: 'http://127.0.0.1:1/', redirectHosts: hosts, headers: {Authorization: 'x'}}, 'headers');
        throwsTypeError({url: 'http://127.0.0.1:1/', redirectHosts: hosts, method: 'POST'}, 'method');
        throwsTypeError({url: 'http://127.0.0.1:1/', redirectHosts: hosts, body: 'x'}, 'body');
        throwsTypeError({url: 'http://127.0.0.1:1/', redirectHosts: 'x'}, 'not a list');
    });

    // The cross-origin https hop is covered in http-redirect.test.js: the test
    // server speaks http only.
    it('a same-origin redirect is still followed', withServer(
        req => req.path === '/a' ? {status: 302, headers: {Location: '/b'}} : {status: 200, body: 'b'},
        url => {
            const res = runSync(request({url: `${url}/a`, redirectHosts: hosts, timeoutMs: 1000}));
            assertEqual(res.status, 200);
            assertEqual(decode(res.bodyBytes), 'b');
        }
    ));
});

describe('http.request: maxBytes', () => {
    it('is refused unless a positive integer', () => {
        for (const maxBytes of [0, -1, 1.5, '10'])
            assertThrows(() => request({url: 'http://127.0.0.1:1/', maxBytes}), String(maxBytes));
    });

    it('a Content-Length over the limit ends without reading the body', withServer(
        () => ({status: 200, body: 'x'.repeat(5000)}),
        url => {
            const res = runSync(request({url, maxBytes: 1000, timeoutMs: 1000}));
            assertEqual(res.error?.kind, 'too_large');
            assertEqual(res.status, 200);
            assertEqual(res.bodyBytes.length, 0);
        }
    ));

    it('a chunked body stops once past the limit', () => {
        const chunk = 'x'.repeat(800);
        const raw = 'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n' +
            `320\r\n${chunk}\r\n`.repeat(4) + '0\r\n\r\n';
        const {url, stop} = startRawServer(raw);
        try {
            const res = runSync(request({url, maxBytes: 1000, timeoutMs: 2000}));
            assertEqual(res.error?.kind, 'too_large');
            assertEqual(res.bodyBytes.length, 0);
            const under = runSync(request({url, maxBytes: 4000, timeoutMs: 2000}));
            assertEqual(under.error, null);
            assertEqual(under.bodyBytes.length, 3200);
        } finally {
            stop();
        }
    });

    it('a body under the limit arrives whole, after a redirect', withServer(
        req => req.path === '/a' ? {status: 302, headers: {Location: '/b'}} : {status: 200, body: 'y'.repeat(150_000)},
        url => {
            const res = runSync(request({url: `${url}/a`, maxBytes: 200_000, timeoutMs: 1000}));
            assertEqual(res.error, null);
            assertEqual(res.status, 200);
            assertEqual(decode(res.bodyBytes), 'y'.repeat(150_000));
            assertDeepEqual(_debug().pendingCancellables, 0);
        }
    ));

    it('without one the default applies, counted on the decoded body', () => {
        // A few KB on the wire, twice the limit once inflated.
        const packed = gzip(new Uint8Array(2 * DEFAULT_MAX_BYTES));
        assertEqual(packed.length < 64 * 1024, true);
        const head = new TextEncoder().encode(
            `HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: ${packed.length}\r\n\r\n`);
        const raw = new Uint8Array(head.length + packed.length);
        raw.set(head);
        raw.set(packed, head.length);
        const {url, stop} = startRawServer(raw);
        try {
            const res = runSync(request({url, timeoutMs: 5000}));
            assertEqual(res.error?.kind, 'too_large');
            assertEqual(res.status, 200);
            assertEqual(res.bodyBytes.length, 0);
        } finally {
            stop();
        }
    });

    it('an error status cut short keeps its status', () => {
        const {url, stop} = startRawServer('HTTP/1.1 429 Too Many Requests\r\nContent-Length: 1000\r\n\r\n{"err');
        try {
            const res = runSync(request({url, maxBytes: 4000, timeoutMs: 2000}));
            assertEqual(res.status, 429);
            assertEqual(res.error, null);
        } finally {
            stop();
        }
    });
});

system.exit(summary());
