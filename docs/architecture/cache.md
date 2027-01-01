---
type: Component
title: Snapshot cache
description: Per-vendor cache directory holding the projected snapshot plus stale, last-error and retry-after sidecars.
tags: [cache, errors]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T20:27:51Z
sources:
  - id: cache
    title: lib/cache.js
    resource: lib/cache.js
  - id: gio-file
    title: lib/gio-file.js
    resource: lib/gio-file.js
  - id: fetch-common
    title: lib/vendors/fetch-common.js
    resource: lib/vendors/fetch-common.js
  - id: creds-file
    title: lib/oauth/creds-file.js
    resource: lib/oauth/creds-file.js
  - id: identity
    title: lib/oauth/identity.js
    resource: lib/oauth/identity.js
---

# Layout

Under `$XDG_CACHE_HOME/ai-usagebar/` (usually `~/.cache/ai-usagebar/`), each vendor has a directory with `usage.json` plus `.last_error` and `.retry_after` sidecars,[^cache] which a payload write clears, and the `.notified` state of [notifications](/features/notifications.md) and the `.trend` samples of the [usage trend](/features/usage-trend.md), which it keeps. `Cache` is storage only: it reads and writes those two through `readText()` / `writeText()` and their owners (`notify.js`, `trend.js`) keep the format, and no write of it has a side effect. Older releases also wrote a `.stale` marker and an `active_vendor` mirror at the root for scripts outside the shell; nothing reads them, so they are no longer written, and one left from before is deleted (`.stale` by the next payload write, `active_vendor` when the indicator starts) rather than kept with a frozen value. The [provider status](/features/provider-status.md) pages reuse the same class under `incidents/<host>`, with only the payload and `.retry_after`.

# Rules

- **Fresh TTL**: a payload under 60 s old is served without HTTP.[^fetch-common]
- **A clock that went back** (a time sync, a dual boot, a restored snapshot) never holds the fetches: a payload whose mtime is more than 60 s ahead (`CLOCK_SLACK_MS`) is not fresh, though `payloadAgeMs()` still reads 0 for display, and a `.retry_after` further away than a backoff lasts is read as none (`readRetryAfter(scope, {nowMs, maxMs})`, which each caller gives its own longest one: 1 hour for the 429 backoff, the TTL for the status page). Before, both waited for the clock to catch up, for hours with no request.[^cache]
- **Projected, not raw**: the payload is always the snapshot (the parser's `codec`, built by `targetedCodec()`), never a response body (the provider status cache, a public status page with no credentials, is the one exception). Every vendor versions it through `encodeSnapshot` / `decodeSnapshot` in `snapshot-cache.js` with a `CACHE_VERSION`: bump it when the snapshot shape changes. DeepSeek's reader also rejects a non-numeric balance rather than coining a zero. Every API-key vendor (Z.AI, OpenRouter, DeepSeek, Kimi, Ollama Cloud, Moonshot, MiniMax, Mistral, Grok and the custom provider) goes through `encodeTargeted` / `decodeTargeted` instead: the payload stores a target (endpoint, region, `keyTarget()` with an FNV-1a `keyFingerprint()`, never the key), and another target throws like a corrupt cache. So a replaced key is fetched at once, even inside the TTL, and its failure shows the error instead of the old key's reading; a cache written before the binding is fetched again once. DeepSeek also stores the [currency choice](/vendors/deepseek.md) a snapshot was read under, checked on read but kept out of the target, so changing it refetches without lifting a 429 backoff. OpenRouter binds its recent models to the management key on top, dropping only those when it changes. The OAuth vendors bind to the account instead, never to a token, since tokens rotate on every refresh: Anthropic to `accountUuid` plus `organizationUuid` from the CLI's `.claude.json` (in the home for the default `~/.claude`, beside the credentials under `CLAUDE_CONFIG_DIR`), OpenAI to the ChatGPT user plus workspace from the `id_token` and `account_id`.[^identity] Kimi without an API key binds to the host plus the user its JWTs name (`sub` or `user_id`). An account it cannot tell is one shared `account:unknown` target.
- **Stale fallback**: a failed fetch returns the cached payload as a `stale` result (`staleResult`). A payload older than 7 days, unparseable, or of another version is never served; the original error is returned instead.
- **Last error**: `.last_error` holds the [FetchError](/architecture/fetch-pipeline.md) behind a stale result, as JSON (of an HTTP error only the provider's reason, as `detail`, at most 300 characters, never the body; a rejected credential keeps the vendor's `loginCommand`, so the stale card says how to sign in again). An older release's `<status>\n<body>` text is read as the error it stands for, and a whole body one stored is reduced to its message when read; anything else reads as no error.
- **429 backoff**: `recordHttpError()` arms a window for an HTTP 429 from any endpoint (usage or token),[^fetch-common] during which no request is made. It lasts what the answer's `Retry-After` asks (seconds or an HTTP date, `retryAfterMs()`), from 4 min 30 s (`RETRY_AFTER_MS`, also without the header) to 1 hour (`MAX_RETRY_AFTER_MS`). A 429 of the token endpoint always gets the short one: the window holds the usage request too, and the CLI may save a new token meanwhile. The lower limit (`UNDER_ONE_POLL_MS` in `lib/poll-loop.js`, also the status page TTL) is under the shortest `refresh-interval` (300 s) on purpose: a pause as long as the interval still held at the next poll, so the real wait was 10 minutes. When `runFetch` gets a `target`, `.retry_after` also stores its fingerprint and only that target waits, so a replaced key does not inherit the old one's backoff; an unscoped marker holds every target back. A cached payload up to 7 days old is served stale with `lastError: {code:'rate-limited', retryInMs}`; without one the result is a `rate-limited` error (not the original error).

- **Async IO**: every read and write is a Gio async call, so the Shell main loop never waits on the disk. The async pieces live in `lib/gio-file.js`, shared with the credential files, the update state and the [context](/features/context-monitor.md) scans.[^gio-file] `atomicWrite()` writes a private sibling tempfile and renames it over the target (a symlink there is replaced, not followed); the credential write-backs (`updateJsonCredentials()` in `lib/oauth/creds-file.js`[^creds-file], which merges into the file as it is on disk at write time), and the update-check state use it too, and so does the self-update installer, which writes the release zip into a temp directory of its own (`GLib.Dir.make_tmp()`), outside `<cacheRoot>`, and deletes it after installing ([update check](/features/update-check.md)). A vendor directory removed while running is re-created on the next write.[^cache]

See [fetch pipeline](/architecture/fetch-pipeline.md) for where these fire.
