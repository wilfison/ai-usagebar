---
type: Component
title: HTTP layer
description: "lib/http.js is the only Soup consumer: async libsoup3 on a shared session, redirects followed by hand within one origin or to listed https hosts, and an optional size limit read by stream."
tags: [http, privacy]
generated:
  by: claude/opus-5-5
  at: 2026-12-22T14:30:00Z
sources:
  - id: http
    title: lib/http.js
    resource: lib/http.js
  - id: redirect
    title: lib/http-redirect.js
    resource: lib/http-redirect.js
  - id: stream
    title: lib/http-stream.js
    resource: lib/http-stream.js
---

# Overview

`lib/http.js` is the only module that imports Soup.[^http] It is async libsoup3 on one shared session, disposed in the extension's `disable()` ([lifecycle](/architecture/lifecycle.md)). Never block the main loop. A request without its own `User-Agent` sends `ai-usagebar/<version-name>`, set by `setUserAgent()` at enable; it is applied per request rather than as the session's `user_agent`, which would override a vendor's own (Anthropic requires the CLI's).

# Redirects

Soup runs with `NO_REDIRECT`; the module follows 301/302/303/307/308 itself, at most 10 hops, and only within the same scheme, host and port, unless the caller lists the host (below). Any other cross-origin redirect is returned as the 3xx, so a credential can never be forwarded to another origin.[^redirect]

The path, query and fragment of a `Location` are kept as they were sent (the `ENCODED_PATH`, `ENCODED_QUERY` and `ENCODED_FRAGMENT` flags of `GLib.Uri`), since a decoded `%2F` or `%26` names another resource. The host is compared decoded and written back escaped, so `api.example.com%2Eevil.example` or `api.example.com%40evil.example` never passes for `api.example.com`. The wider `ENCODED` flag is avoided: it still decodes the host, but `to_string()` then writes it unescaped, and the URL that is requested could name a host other than the one compared.[^redirect]

## Listed hosts

`redirectHosts`, a list of host names (empty by default), lets a request also follow a redirect to another origin when the target is `https` on port 443, has no userinfo, and its host, in lower case, is exactly one of the list. It exists for release assets, which GitHub serves from `release-assets.githubusercontent.com`. Since that hop leaves the origin, `request()` throws `TypeError` at once when the list is not empty and the call also has a header of its own (the `User-Agent` it adds does not count), a method other than `GET`, or a body: the option can never forward an API key or replay a POST. The 10-hop limit counts every hop of the chain, whatever its origin.[^redirect]

# Size limit

`request()` reads every answer as a stream (`send_async`, then 64 KB chunks of the `GInputStream`), up to `maxBytes` (a positive integer). A `Content-Length` over the limit ends the answer without reading its body, and a body without one stops being read once past it. Both resolve, without rejecting, with the status and headers of the answer, an empty `bodyBytes` and `error: {kind: 'too_large', message}`. Every request has a limit: `DEFAULT_MAX_BYTES` (4 MiB) unless the caller gives its own, as the update download does, so there is no unlimited read left. The bytes are counted after content decoding, so a small gzip answer that inflates to hundreds of megabytes stops at the limit too: the requests run inside gnome-shell, and an endpoint the user typed (the custom provider) could otherwise take the session down by memory. `runFetch` records such an answer as a `failed` error ("the response is too large") with the stale fallback, since unlike a transport failure it will not pass on its own.[^http] The streamed read lives in `lib/http-stream.js`, which takes the session and message from `lib/http.js` and imports no Soup.[^stream]

# Timeout and cancelling

Default timeout is 10 s, for the whole redirect chain. The caller's cancellable, the timeout and `disposeSession()` all set off one cancellable per request (`startGuard()`), so `request()` always settles: it resolves with an `error` (`timeout`, `cancelled`, `transport`) and never rejects. Only bad arguments (no url, headers that are not a plain object, a body of an unsupported type) throw, at once; an invalid URL resolves as `transport`.[^http] An answer of 3xx or more whose body breaks off mid-read resolves with its status and an empty body, so a 429 still arms the backoff; a 2xx cut short is `transport`, as its payload is needed. Pure helpers sit in `lib/http-util.js`. A caller already cancelled is answered at once, without opening a session.

# A request that outlives disable()

`finishOnceSent` marks a request whose answer must not be lost. Once sent, only its timeout ends it (it must have one): neither the caller's cancellable nor `disposeSession()` does, and it has a session of its own, aborted when it settles. Only `postTokenRefresh()` uses it, with 15 s: the token endpoints rotate the refresh token, so an answer dropped by the screen lock would leave the CLI with a spent one. The new pair is saved, then the fetch stops, as every later request sees the cancelled signal.[^http] It is the one exception to the release rule of the [lifecycle](/architecture/lifecycle.md).
