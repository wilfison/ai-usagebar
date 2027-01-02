---
type: Vendor
title: MiniMax
description: MiniMax Token Plan interval and weekly quota, per region instance, with the video pool when the plan has one.
tags: [api-key, vendors]
generated:
  by: claude/opus-5-6
  at: 2027-01-02T16:55:53Z
sources:
  - id: main
    title: lib/vendors/minimax/main.js
    resource: lib/vendors/minimax/main.js
  - id: parser
    title: lib/vendors/minimax/parser.js
    resource: lib/vendors/minimax/parser.js
  - id: section
    title: lib/vendors/minimax/section.js
    resource: lib/vendors/minimax/section.js
---

# Overview

The MiniMax Token Plan quota. Off by default; key from `MINIMAX_API_KEY` or the prefs, and it must be a Token Plan key: a pay-as-you-go key does not work. A port of upstream `src/minimax/`; not checked live against the API.

Calls `GET {base}/v1/token_plan/remains` with a Bearer key. `minimax-region` picks the instance: `global` is `api.minimax.io`, `cn` is `api.minimaxi.com`. They are separate instances and a key works on one only.[^parser] It is in `refetchOn`, so another region is fetched at once.

# Parsing

Four traps of the API, all handled in the parser:[^parser]

1. It answers HTTP 200 even on failure; `base_resp.status_code` is the real status. Any code other than 0 is an error, reported by code only (`status_msg` is never shown). `1004` (no key) and `2049` (key not valid for this instance) are rewritten to a 401 before the [fetch pipeline](/architecture/fetch-pipeline.md) sees them, so they read as a rejected credential and fall back to the cache.[^main]
2. Percentages are what remains; they are inverted to consumed and clamped to 0..100.
3. Each row carries its own window bounds (`start_time`/`end_time`, `weekly_start_time`/`weekly_end_time`): `general` rolls every 5 h, `video` every 24 h. 5 h and 7 days are only fallbacks when a pair gives no positive duration.
4. Timestamps are epoch milliseconds; a value `<= 0` means no reset.

The `general` bucket feeds the session (interval) and weekly windows; without it the first non-`video` row is used, and with none at all it is a schema error, never 0%. A `video` bucket adds two rows to the card.[^section]

# Cache

The snapshot stores a target: the endpoint plus an FNV-1a fingerprint of the key, never the key. A cache from another instance or key is discarded, so another account's quota is never shown. `CACHE_VERSION` is 1.[^parser]

# Display

Windows carry their own duration, so pace and elapsed work as for Claude. `notifyRows` lists every window with a reset, for the [notification](/features/notifications.md) threshold. Tokens are in [label placeholders](/features/label-placeholders.md).
