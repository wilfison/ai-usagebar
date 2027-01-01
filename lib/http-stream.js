// Streamed reads for lib/http.js, whose every answer has a size limit. No
// Soup import: the session and message come from lib/http.js.
import GLib from 'gi://GLib';

import {isCancelled} from './gio-file.js';
import {bytesToU8, EMPTY, headersToObject} from './http-util.js';

const READ_CHUNK = 64 * 1024;

// An answer whose body broke off counts when it is an error status: a 429
// must arm the backoff. A 2xx needs its payload.
export function keepsStatus(msg, e) {
    return msg.status_code >= 300 && !isCancelled(e);
}

export function closeQuietly(stream) {
    stream.close_async(GLib.PRIORITY_DEFAULT, null, (s, r) => {
        try {
            s.close_finish(r);
        } catch (_) { /* best-effort */ }
    });
}

// Reads `stream` to its end in chunks: the bytes, or null once past `maxBytes`.
export function readLimited(stream, maxBytes, cancellable) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        const next = () => stream.read_bytes_async(READ_CHUNK, GLib.PRIORITY_DEFAULT, cancellable, (s, r) => {
            let chunk;
            try {
                chunk = bytesToU8(s.read_bytes_finish(r));
            } catch (e) {
                reject(e);
                return;
            }
            if (chunk.length === 0) {
                const out = new Uint8Array(total);
                let at = 0;
                for (const c of chunks) {
                    out.set(c, at);
                    at += c.length;
                }
                resolve(out);
                return;
            }
            total += chunk.length;
            if (total > maxBytes) {
                resolve(null);
                return;
            }
            chunks.push(chunk);
            next();
        });
        next();
    });
}

// Sends one message: `{status, headers, bodyBytes}`, or a rejection. The body
// is streamed and never held past `maxBytes`; `tooLarge` marks an answer cut there.
export async function exchangeLimited(session, msg, cancellable, maxBytes) {
    const stream = await new Promise((resolve, reject) => {
        session.send_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (sess, result) => {
            try {
                resolve(sess.send_finish(result));
            } catch (e) {
                reject(e);
            }
        });
    });
    const status = msg.status_code;
    const headers = headersToObject(msg.get_response_headers());
    const declared = Number(headers['content-length']);
    let bodyBytes = null;
    try {
        if (!(declared > maxBytes))
            bodyBytes = await readLimited(stream, maxBytes, cancellable);
    } catch (e) {
        if (!keepsStatus(msg, e))
            throw e;
        bodyBytes = EMPTY;
    } finally {
        closeQuietly(stream);
    }
    return bodyBytes === null
        ? {status, headers, bodyBytes: EMPTY, tooLarge: true}
        : {status, headers, bodyBytes};
}
