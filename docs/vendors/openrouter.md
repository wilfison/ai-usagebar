---
type: Vendor
title: OpenRouter
description: Credit balance and usage from the OpenRouter API; a management key adds recent models.
tags: [api-key, vendors]
generated:
  by: claude/opus-5-5
  at: 2026-12-12T18:21:11Z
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

It has no usage windows, so the shared `session_` / `weekly_` [placeholders](/features/label-placeholders.md) hold the consumed share.[^parser] Snapshot `CACHE_VERSION` is 2, bound to the inference key; the recent models are bound to the management key too, so replacing or removing it drops them from the cache without refetching the usage ([cache](/architecture/cache.md)).

Wired through the [vendor adapter](/architecture/vendor-adapters.md); failures follow the [fetch pipeline](/architecture/fetch-pipeline.md).
