---
type: Vendor
title: Anthropic (Claude)
description: Session and weekly usage from the Claude OAuth usage endpoint, using the Claude Code credentials with auto refresh.
tags: [oauth, vendors]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T19:23:41Z
sources:
  - id: main
    title: lib/vendors/anthropic/main.js
    resource: lib/vendors/anthropic/main.js
  - id: oauth
    title: lib/oauth/anthropic.js
    resource: lib/oauth/anthropic.js
  - id: section
    title: lib/vendors/anthropic/section.js
    resource: lib/vendors/anthropic/section.js
  - id: sessions
    title: lib/vendors/anthropic/sessions.js
    resource: lib/vendors/anthropic/sessions.js
  - id: parser
    title: lib/vendors/anthropic/parser.js
    resource: lib/vendors/anthropic/parser.js
  - id: credits
    title: lib/vendors/anthropic/credits.js
    resource: lib/vendors/anthropic/credits.js
  - id: present
    title: lib/vendors/anthropic/present.js
    resource: lib/vendors/anthropic/present.js
---

# Overview

Reads `~/.claude/.credentials.json` (OAuth) and calls `https://api.anthropic.com/api/oauth/usage?cedar_ember=1`; a token expiring within 300 s is refreshed against `https://platform.claude.com/v1/oauth/token` through the shared refresh in `lib/oauth/` and written back to the same file.[^main] The write-back merges into the file: fields the extension does not know, at the top level (`mcpOAuth`) or inside `claudeAiOauth` (`accountUuid`), are kept, and an empty `subscriptionType` or `rateLimitTier` is not added. `refreshTokenExpiresAt` follows its token: it is set from `refresh_token_expires_in` when the answer has it, and dropped when the refresh token rotated without one.[^oauth] The merge runs on the file as it is on disk at that moment (`updateJsonCredentials()` in `lib/oauth/creds-file.js`): one that cannot be read or parsed then (the CLI caught mid-write) is tried once more, after which the object the fetch read stands in for it, so the other fields are never rebuilt from nothing. A file that by then holds another refresh token than the one just spent (a login or a refresh by the CLI in the meantime) is left alone, and the fetch ends without an error, on the cached reading if there is one; the next one reads the new login.[^oauth] A credentials file that is a symlink stays one: the write goes to the file it ends at (`linkTarget()` in `lib/gio-file.js`), which must be a regular file and the same one the kernel finds (`id::file`). A broken link, a loop, more than 8 links, a target that cannot be told for sure or cannot be written is replaced by a plain file instead, since the rotated token exists nowhere else by then. A token endpoint that rejects the refresh token with a 4xx other than 408 and 429 (400 "Refresh token expired") does not stop the fetch: its error is cleared and the usage request goes out with the current access token, so the result is the live reading or that request's own error rather than the cached weekly figure. A 408, 429 or 5xx still stops before usage, as a plain HTTP error: the login may be fine, so the card does not ask to sign in again.[^main]

Shows session and weekly usage (no session row on a verified Ultra plan), model-scoped caps, extra usage, cloud session credits, usage credits, banked resets and plan.[^parser][^section] The money blocks are parsed in `credits.js`[^credits] and formatted in `present.js`.[^present] Optionally the [context monitor](/features/context-monitor.md) adds the Claude Code sessions.[^sessions] While `status.claude.com` flags Claude Code or the Claude API, the card carries the [provider status](/features/provider-status.md) mark.

`tools/smoke-anthropic-refresh.js` is a manual smoke for the refresh path. Snapshot `CACHE_VERSION` is 4, bound to the signed-in account and organization from `.claude.json`, so a new `claude` login never shows the previous account's usage while a token refresh keeps the cache ([cache](/architecture/cache.md)).
