import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup';

import {isCancelled} from './gio-file.js';
import {redirectOf} from './http-redirect.js';
import {bytesToU8, encodeBody, headersToObject, validateHeaders} from './http-util.js';

const DEFAULT_TIMEOUT_MS = 10_000;

let _userAgent = 'ai-usagebar';
let _session = null;
const _pendingCancellables = new Set();
const _activeTimeouts = new Set();

// The agent of requests that set none; the extension adds its version at
// enable. Applied per request, not as the session's `user_agent`, which
// would override a vendor's own (Anthropic requires the CLI's).
export function setUserAgent(userAgent) {
    _userAgent = userAgent;
}

export function getSession() {
    if (_session === null)
        _session = new Soup.Session();
    return _session;
}

export function disposeSession() {
    for (const c of _pendingCancellables) {
        try {
            c.cancel();
        } catch (_) { /* best-effort */ }
    }
    _pendingCancellables.clear();
    for (const id of _activeTimeouts) {
        try {
            GLib.Source.remove(id);
        } catch (_) { /* best-effort */ }
    }
    _activeTimeouts.clear();
    _session?.abort();
    _session = null;
}

export function _debug() {
    return {
        activeTimeouts: _activeTimeouts.size,
        pendingCancellables: _pendingCancellables.size,
        sessionExists: _session !== null,
    };
}

// One cancellable for a whole request, redirects included, set off by the
// caller, by the timeout or by disposeSession(). `release()` undoes it all.
function startGuard(callerCancellable, timeoutMs) {
    const cancellable = new Gio.Cancellable();
    _pendingCancellables.add(cancellable);

    let linkHandlerId = 0;
    if (callerCancellable?.is_cancelled())
        cancellable.cancel();
    else if (callerCancellable)
        linkHandlerId = callerCancellable.connect(() => cancellable.cancel());

    const guard = {cancellable, timedOut: false};
    let timeoutId = 0;
    if (timeoutMs > 0) {
        timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
            guard.timedOut = true;
            _activeTimeouts.delete(timeoutId);
            cancellable.cancel();
            return GLib.SOURCE_REMOVE;
        });
        _activeTimeouts.add(timeoutId);
    }

    guard.release = () => {
        // Gone already when it fired or disposeSession() removed it.
        if (_activeTimeouts.delete(timeoutId))
            GLib.Source.remove(timeoutId);
        if (linkHandlerId !== 0) {
            try {
                callerCancellable.disconnect(linkHandlerId);
            } catch (_) { /* best-effort */ }
        }
        _pendingCancellables.delete(cancellable);
    };
    return guard;
}

function buildMessage({url, method, bodyBytes}, headers) {
    let msg;
    try {
        msg = Soup.Message.new(method, url);
    } catch (e) {
        throw new Error(`invalid URL: ${e?.message ?? e}`);
    }
    if (msg === null)
        throw new Error('invalid URL');
    msg.set_flags(Soup.MessageFlags.NO_REDIRECT);

    const reqHeaders = msg.get_request_headers();
    reqHeaders.replace('User-Agent', _userAgent);
    for (const [name, value] of Object.entries(headers))
        reqHeaders.replace(name, String(value));

    if (bodyBytes !== null)
        msg.set_request_body_from_bytes(null, GLib.Bytes.new(bodyBytes));
    return msg;
}

// Sends one message: `{status, headers, bodyBytes}`, or a rejection.
function exchange(session, msg, cancellable) {
    return new Promise((resolve, reject) => {
        session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (sess, result) => {
            try {
                const bytes = sess.send_and_read_finish(result);
                resolve({
                    // get_status() returns a Soup.Status, and gjs throws on a
                    // code outside that enum (429).
                    status: msg.status_code,
                    headers: headersToObject(msg.get_response_headers()),
                    bodyBytes: bytesToU8(bytes),
                });
            } catch (e) {
                reject(e);
            }
        });
    });
}

function failure(e, timedOut, timeoutMs) {
    let error = {kind: 'transport', message: e?.message ?? String(e)};
    if (timedOut)
        error = {kind: 'timeout', message: `request timed out after ${timeoutMs}ms`};
    else if (isCancelled(e))
        error = {kind: 'cancelled', message: 'request cancelled'};
    return {status: 0, headers: {}, bodyBytes: new Uint8Array(0), error};
}

async function send(first, headers, {timeoutMs, callerCancellable}) {
    const session = getSession();
    const guard = startGuard(callerCancellable, timeoutMs);
    try {
        let res, next = {...first, hops: 0};
        while (next !== null) {
            const current = next;
            res = await exchange(session, buildMessage(current, headers), guard.cancellable);
            next = redirectOf(res, current);
        }
        return {...res, error: null};
    } catch (e) {
        return failure(e, guard.timedOut, timeoutMs);
    } finally {
        guard.release();
    }
}

// Throws at once on bad arguments; otherwise (an invalid URL included) resolves to
// `{status, headers, bodyBytes, error}` and never rejects. `error` is
// `{kind: 'timeout'|'cancelled'|'transport', message}` when there was no
// answer, and any HTTP status is an answer.
export function request(opts) {
    const o = opts ?? {};
    if (!o.url || typeof o.url !== 'string')
        throw new TypeError('request: url is required');
    const headers = validateHeaders(o.headers);
    const first = {url: o.url, method: o.method ?? 'GET', bodyBytes: encodeBody(o.body)};
    return send(first, headers, {timeoutMs: o.timeoutMs ?? DEFAULT_TIMEOUT_MS, callerCancellable: o.cancellable ?? null});
}
