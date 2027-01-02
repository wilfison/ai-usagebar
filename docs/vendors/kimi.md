---
type: Vendor
title: Kimi
description: Weekly quota and 5h window from the Kimi coding API, with an API key or the Kimi Code CLI login, by region.
tags: [api-key, oauth, vendors]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T19:23:41Z
sources:
  - id: main
    title: lib/vendors/kimi/main.js
    resource: lib/vendors/kimi/main.js
  - id: login
    title: lib/vendors/kimi/login.js
    resource: lib/vendors/kimi/login.js
  - id: oauth
    title: lib/oauth/kimi.js
    resource: lib/oauth/kimi.js
  - id: dir-lock
    title: lib/oauth/dir-lock.js
    resource: lib/oauth/dir-lock.js
  - id: parser
    title: lib/vendors/kimi/parser.js
    resource: lib/vendors/kimi/parser.js
---

# Overview

Calls `/coding/v1/usages` and `/coding/v1/me` (only for the plan's name).[^main] Shows the weekly quota (or the monthly pool on newer accounts), the 5h window and the plan. The parser projects each block to the shared window shape (`utilizationPct`, `resetsAt`, `windowMs`) plus its counts (`used`, `limit`, `remaining`, for the [label](/features/label-placeholders.md)), `null` when absent; a 5h window with a zero limit counts as absent, and the monthly pool is only a ratio with no `windowMs`, so no counts and no pace.[^parser] Snapshot `CACHE_VERSION` is 4, bound to the key or the account ([cache](/architecture/cache.md)).

Wired through the [vendor adapter](/architecture/vendor-adapters.md); failures follow the [fetch pipeline](/architecture/fetch-pipeline.md).

# Region

kimi.com (mainland China) and kimi.ai are separate deployments: a key or a login of one means nothing to the other. `kimi-region` picks the hosts (`api.` and `auth.`): `cn`, `global`, or `auto` (default), which reads the `region` marker of the CLI home and is `cn` without one. It applies to an API key too. Changing it fetches at once.[^main]

# Credential

An API key (`KIMI_API_KEY` or inline) wins. Without one the bearer is the login of the Kimi Code CLI in `~/.kimi-code/credentials/kimi-code.json`, or the file `kimi-credentials-path` names. The CLI home, with the region marker and the lock, is derived from that path when the file sits in a `credentials` directory.[^oauth] Either one turns Kimi on by itself ([auto-enable](/features/auto-enable.md)).

The access token lives 15 minutes, so a poll that finds it within two minutes of its end refreshes it. The server rotates the refresh token on every grant: a pair kept only here would log the CLI out, so the new one is written back to the CLI's file, keeping the fields it does not know and, when that file is a symlink, the link, as for [Anthropic](/vendors/anthropic.md).[^oauth] A refused refresh goes on with the current token, and the usage request decides the error, which then says to run `kimi`.[^login]

# The lock

Kimi Code guards its file with npm's `proper-lockfile`, so the refresh takes the same lock: the directory `<home>/oauth/kimi-code.lock`, made by one `mkdir`, kept alive by its mtime and free to take after 5 s without a touch.[^dir-lock] Once it is held the file is read again, since the CLI may have rotated the pair meanwhile. A lock not won in 20 s sends nothing and shows the last reading.

The directory stays empty and the holder recognises its lock by the mtime it last set. Upstream keeps an owner file inside instead, which the `rmdir` of the CLI could not remove after a crash.

A `disable()` (the screen lock) during the refresh does not lose the new pair: the request finishes and the pair is saved ([HTTP layer](/architecture/http.md)). A shell that dies, or a server that takes over 15 s, between the grant and the write still does, and the CLI then asks to log in again; the same holds for the other OAuth vendors.
