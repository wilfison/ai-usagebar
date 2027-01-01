import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup';

function collectRequest(msg) {
    const method = msg.get_method();
    const uri = msg.get_uri();
    const path = uri?.get_path() ?? '/';
    const query = uri?.get_query() ?? null;
    const target = query === null ? path : `${path}?${query}`;
    const headers = {};
    msg.get_request_headers().foreach((name, value) => {
        headers[name.toLowerCase()] = value;
    });
    let bodyBytes = new Uint8Array(0);
    const reqBody = msg.get_request_body();
    const flat = reqBody?.flatten?.();
    const data = flat?.get_data?.();
    if (data)
        bodyBytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    return {method, path, target, headers, bodyBytes};
}

function writeResponse(msg, r) {
    msg.set_status(r.status ?? 200, null);
    const respHeaders = msg.get_response_headers();
    let contentType = null;
    if (r.headers) {
        for (const [k, v] of Object.entries(r.headers)) {
            if (k.toLowerCase() === 'content-type')
                contentType = String(v);
            else
                respHeaders.append(k, String(v));
        }
    }
    let body = r.body ?? '';
    if (typeof body === 'string')
        body = new TextEncoder().encode(body);
    // libsoup3 asserts content_type != NULL when body is non-empty.
    if (body.length > 0 && contentType === null)
        contentType = 'application/octet-stream';
    msg.set_response(contentType, Soup.MemoryUse.COPY, body);
}

export function startServer(handler) {
    // Raw, or the server would decode the path a test looks at.
    const server = new Soup.Server({raw_paths: true});
    server.add_handler(null, (srv, msg /*, path, query */) => {
        let r;
        try {
            r = handler(collectRequest(msg)) ?? {};
        } catch (e) {
            r = {status: 500, body: `handler threw: ${e?.message ?? e}`};
        }
        if (r.delayMs && r.delayMs > 0) {
            srv.pause_message(msg);
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, r.delayMs, () => {
                writeResponse(msg, r);
                srv.unpause_message(msg);
                return GLib.SOURCE_REMOVE;
            });
        } else {
            writeResponse(msg, r);
        }
    });

    server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
    const uris = server.get_uris();
    if (!uris || uris.length === 0) {
        server.disconnect();
        return Promise.reject(new Error('startServer: no listening URI'));
    }
    const url = uris[0].to_string().replace(/\/$/, '');

    return Promise.resolve({
        url,
        stop() {
            server.disconnect();
        },
    });
}

// A server that answers every connection with `raw` (text or bytes) and then
// closes it, for answers Soup.Server will not send, like a body cut short.
export function startRawServer(raw) {
    const bytes = raw instanceof Uint8Array ? raw : new TextEncoder().encode(raw);
    const service = new Gio.SocketService();
    const port = service.add_any_inet_port(null);
    service.connect('incoming', (_svc, conn) => {
        // Read the request first: closing over unread data would reset the
        // connection before the client reads the answer.
        conn.get_input_stream().read_bytes_async(65536, GLib.PRIORITY_DEFAULT, null, (stream, res) => {
            stream.read_bytes_finish(res);
            conn.get_output_stream().write_all(bytes, null);
            conn.close(null);
        });
        return true;
    });
    service.start();
    return {
        url: `http://127.0.0.1:${port}`,
        stop() {
            service.stop();
            service.close();
        },
    };
}
