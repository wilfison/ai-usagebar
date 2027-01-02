---
type: Vendor
title: OpenRouter
description: Credit balance and usage from the OpenRouter API; a management key adds recent models.
tags: [api-key, vendors]
generated:
  by: claude/opus-5-6
  at: 2027-01-02T16:55:53Z
sources:
  - id: main
    title: lib/vendors/openrouter/main.js
    resource: lib/vendors/openrouter/main.js
  - id: parser
    title: lib/vendors/openrouter/parser.js
    resource: lib/vendors/openrouter/parser.js
  - id: activity
    title: lib/vendors/openrouter/activity.js
    resource: lib/vendors/openrouter/activity.js
---

# Overview

Calls `/credits` and `/key` under `https://openrouter.ai/api/v1` with `OPENROUTER_API_KEY`. `/activity` answers only to a management key (`OPENROUTER_MANAGEMENT_API_KEY`), which adds the two most recently used models.[^main][^activity]

It has no usage windows, so the shared `session_` / `weekly_` [placeholders](/features/label-placeholders.md) hold the consumed share.[^parser] Snapshot `CACHE_VERSION` is 2, bound to the inference key; the recent models are bound to the management key too, so removing it drops them without refetching the usage. A cache whose models were not asked with the key there is now does not answer as a fresh one (`parseCacheJson()` with `fresh`), so a key just saved shows its models at once; it still serves as a stale fallback, without them ([cache](/architecture/cache.md)).

Wired through the [vendor adapter](/architecture/vendor-adapters.md); failures follow the [fetch pipeline](/architecture/fetch-pipeline.md).
