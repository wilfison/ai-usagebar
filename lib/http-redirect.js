// Redirects are followed by hand, and only within one origin.
import GLib from 'gi://GLib';

const MAX_REDIRECTS = 10;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const DEFAULT_PORTS = {http: 80, https: 443};
// The path and query go out as they were sent: decoded, `%2F` and `%26` would
// name another resource. Not `ENCODED`: it makes to_string() write the host
// without escaping it, and `a%40b` would come out as the host `b`.
const URI_FLAGS = GLib.UriFlags.ENCODED_PATH | GLib.UriFlags.ENCODED_QUERY | GLib.UriFlags.ENCODED_FRAGMENT;

function effectivePort(uri) {
    const port = uri.get_port();
    return port === -1 ? DEFAULT_PORTS[uri.get_scheme()] ?? -1 : port;
}

// The absolute redirect target when it keeps the scheme, host and port of
// `base`; null for a cross-origin or unparseable Location.
function sameOriginTarget(base, location) {
    if (!location)
        return null;
    try {
        const from = GLib.Uri.parse(base, URI_FLAGS);
        const to = from.parse_relative(location, URI_FLAGS);
        const same = to.get_scheme() === from.get_scheme() &&
            (to.get_host() ?? '').toLowerCase() === (from.get_host() ?? '').toLowerCase() &&
            effectivePort(to) === effectivePort(from);
        return same ? to.to_string() : null;
    } catch (_e) {
        return null;
    }
}

// The request that follows a redirect answer (`{status, headers}`) to
// `{url, method, bodyBytes, hops}`, or null when that answer is the final one:
// no redirect, too many of them, or one to another origin, which would get
// the caller's credentials.
export function redirectOf({status, headers}, {url, method, bodyBytes, hops}) {
    if (!REDIRECT_STATUSES.has(status) || hops >= MAX_REDIRECTS)
        return null;
    const target = sameOriginTarget(url, headers.location);
    if (target === null)
        return null;
    // 303 always becomes a bodiless GET.
    return status === 303
        ? {url: target, method: 'GET', bodyBytes: null, hops: hops + 1}
        : {url: target, method, bodyBytes, hops: hops + 1};
}
