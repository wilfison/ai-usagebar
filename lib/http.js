import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup';

import {isCancelled} from './gio-file.js';
import {redirectOf} from './http-redirect.js';
import {exchangeLimited, keepsStatus} from './http-stream.js';
import {bytesToU8, CANCELLED, EMPTY, encodeBody, headersToObject, noAnswer, validateHeaders} from './http-util.js';

const DEFAULT_TIMEOUT_MS = 10_000;

let _userAgent = 'ai-usagebar';
let _session = null;
// What disposeSession() ends, and what it leaves to finish (`finishOnceSent`).
const _active = {cancellables: new Set(), timeouts: new Set()};
const _finishing = {cancellables: new Set(), timeouts: new Set()};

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
    for (const c of _active.cancellables) {
        try {
            c.cancel();
        } catch (_) { /* best-effort */ }
    }
    _active.cancellables.clear();
    for (const id of _active.timeouts) {
        try {
            GLib.Source.remove(id);
        } catch (_) { /* best-effort */ }
    }
    _active.timeouts.clear();
    _session?.abort();
    _session = null;
}

export function _debug() {
    return {
        activeTimeouts: _active.timeouts.size,
        pendingCancellables: _active.cancellables.size,
        finishing: _finishing.cancellables.size,
        sessionExists: _session !== null,
    };
}

// One cancellable for a whole request, redirects included, set off by the
// caller, by the timeout or by disposeSession(); with `finishOnceSent` by the
// timeout alone. `release()` undoes it all.
function startGuard(callerCancellable, timeoutMs, finishOnceSent) {
    const {cancellables, timeouts} = finishOnceSent ? _finishing : _active;
    const cancellable = new Gio.Cancellable();
    cancellables.add(cancellable);

    let linkHandlerId = 0;
    if (callerCancellable && !finishOnceSent)
        linkHandlerId = callerCancellable.connect(() => cancellable.cancel());

    const guard = {cancellable, timedOut: false};
    let timeoutId = 0;
    if (timeoutMs > 0) {
        timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
            guard.timedOut = true;
            timeouts.delete(timeoutId);
            cancellable.cancel();
            return GLib.SOURCE_REMOVE;
        });
        timeouts.add(timeoutId);
    }

    guard.release = () => {
        // Gone already when it fired or disposeSession() removed it.
        if (timeouts.delete(timeoutId))
            GLib.Source.remove(timeoutId);
        if (linkHandlerId !== 0) {
            try {
                callerCancellable.disconnect(linkHandlerId);
            } catch (_) { /* best-effort */ }
        }
        cancellables.delete(cancellable);
    };
    return guard;
}

function buildMessage({url, method, bodyBytes}, headers) {
    let msg;
    try {
        msg = Soup.Message.new(method, url);
    } catch (e) {
        throw new Error(`invalid URL: ${e?.message ?? e}`, {cause: e});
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
            let bodyBytes;
            try {
                bodyBytes = bytesToU8(sess.send_and_read_finish(result));
            } catch (e) {
                if (!keepsStatus(msg, e)) {
                    reject(e);
                    return;
                }
                bodyBytes = EMPTY;
            }
            resolve({
                // get_status() returns a Soup.Status, and gjs throws on a
                // code outside that enum (429).
                status: msg.status_code,
                headers: headersToObject(msg.get_response_headers()),
                bodyBytes,
            });
        });
    });
}

function failure(e, timedOut, timeoutMs) {
    let error = {kind: 'transport', message: e?.message ?? String(e)};
    if (timedOut)
        error = {kind: 'timeout', message: `request timed out after ${timeoutMs}ms`};
    else if (isCancelled(e))
        error = CANCELLED;
    return noAnswer(error);
}

async function send(first, headers, {timeoutMs, callerCancellable, finishOnceSent, redirectHosts, maxBytes}) {
    // Before getSession(): a fetch that goes on after disable() must not open
    // a session nobody disposes.
    if (callerCancellable?.is_cancelled())
        return noAnswer(CANCELLED);
    const session = finishOnceSent ? new Soup.Session() : getSession();
    const guard = startGuard(callerCancellable, timeoutMs, finishOnceSent);
    try {
        let res, next = {...first, hops: 0};
        while (next !== null) {
            const current = next;
            const msg = buildMessage(current, headers);
            res = maxBytes === null
                ? await exchange(session, msg, guard.cancellable)
                : await exchangeLimited(session, msg, guard.cancellable, maxBytes);
            if (res.tooLarge) {
                const {status, headers: resHeaders} = res;
                return {status, headers: resHeaders, bodyBytes: EMPTY,
                    error: {kind: 'too_large', message: `response over ${maxBytes} bytes`}};
            }
            next = redirectOf(res, current, redirectHosts);
        }
        return {...res, error: null};
    } catch (e) {
        return failure(e, guard.timedOut, timeoutMs);
    } finally {
        guard.release();
        if (finishOnceSent)
            session.abort();
    }
}

function checkRedirectHosts(hosts) {
    if (hosts === undefined || hosts === null)
        return [];
    if (!Array.isArray(hosts) || hosts.some(h => typeof h !== 'string' || h === ''))
        throw new TypeError('request: redirectHosts must be a list of host names');
    return hosts.map(h => h.toLowerCase());
}

// Throws at once on bad arguments; otherwise (an invalid URL included) resolves to
// `{status, headers, bodyBytes, error}` and never rejects. `error` is
// `{kind: 'timeout'|'cancelled'|'transport', message}` when there was no
// answer, and any HTTP status is an answer; `{kind: 'too_large'}` keeps the
// status and headers of an answer whose body passed `maxBytes`.
// `redirectHosts` lets a bare GET (no headers, no body) follow a redirect to
// those https hosts too, as a release asset needs. `maxBytes` streams the
// body and stops reading past it.
// `finishOnceSent` is for a request whose answer must not be lost: once sent,
// only its timeout ends it, not the caller nor disposeSession(), so it can
// outlive disable(). It needs a timeout. Only the OAuth token refresh uses it.
export function request(opts) {
    const o = opts ?? {};
    if (!o.url || typeof o.url !== 'string')
        throw new TypeError('request: url is required');
    if (o.finishOnceSent && o.timeoutMs <= 0)
        throw new TypeError('request: finishOnceSent needs a timeout');
    const headers = validateHeaders(o.headers);
    const first = {url: o.url, method: o.method ?? 'GET', bodyBytes: encodeBody(o.body)};
    const redirectHosts = checkRedirectHosts(o.redirectHosts);
    if (redirectHosts.length > 0 &&
        (Object.keys(headers).length > 0 || first.method !== 'GET' || first.bodyBytes !== null))
        throw new TypeError('request: redirectHosts is only for a GET with no headers and no body');
    const maxBytes = o.maxBytes ?? null;
    if (maxBytes !== null && !(Number.isInteger(maxBytes) && maxBytes > 0))
        throw new TypeError('request: maxBytes must be a positive integer');
    return send(first, headers, {
        timeoutMs: o.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        callerCancellable: o.cancellable ?? null,
        finishOnceSent: o.finishOnceSent === true,
        redirectHosts,
        maxBytes,
    });
}
