---
type: Vendor
title: Mistral
description: Mistral monthly API and Vibe Code budgets from the billing endpoints, with an API key allowed to read billing usage.
tags: [api-key, vendors]
generated:
  by: claude/opus-5-5
  at: 2026-12-05T22:00:00Z
sources:
  - id: main
    title: lib/vendors/mistral/main.js
    resource: lib/vendors/mistral/main.js
  - id: parser
    title: lib/vendors/mistral/parser.js
    resource: lib/vendors/mistral/parser.js
  - id: errors
    title: lib/vendors/mistral/errors.js
    resource: lib/vendors/mistral/errors.js
---

# Overview

The monthly budgets of a Mistral account: the API allowance (Studio) and the Vibe Code one. Off by default; key from `MISTRAL_API_KEY` or the prefs.[^main] A port of upstream `src/mistral/`; not checked live against the API. Unlike upstream, where Mistral is opt-in only, [auto-enable](/features/auto-enable.md) also considers it.

Calls `GET https://api.mistral.ai/v1/billing/budget` (required) and `/v1/billing/subscription` (best effort: on failure the budgets still show and the plan stays empty), both with a Bearer key.[^main]

# Parsing

`vibe_budget` is required; `api_budget` is optional, and without it there is no API window rather than 0%. `usage_percentage` above 100 is clamped; a negative percentage or allowance is a schema error. A missing `currency` reads as USD; anything but a 3-letter uppercase code, or two budgets in different currencies, is a schema error. `reset_at` is optional RFC 3339. The subscription's `payg_enabled` backs up the API flag (only when there is an API window) and `vibe_payg_enabled` the Vibe one.[^parser]

A calendar month has no fixed length, so the windows have no pace and no elapsed marker: `{session_elapsed}` stays `0` and the pace tokens empty. Without an API budget `{session_pct}` is `0` and `{session_reset}` `-`, so the default label still reads well.[^parser]

# Errors and cache

The snapshot stores a target (endpoint and an FNV-1a fingerprint of the key, never the key); another key's cache is neither reused nor a stale fallback. HTTP 401 and 403 keep the last matching cache, stale, like the other key vendors; no response body is stored. A 403 is recorded with Mistral's own `billing-permission` code (`classifyStatus`, worded by `errors.js` through the adapter's `errorTexts`), so an error with no cache and the `lastError` of a stale fallback both carry it; either way the card explains that the organization needs the `see_org_inference_usage` permission.[^main][^errors]

Tokens are in [label placeholders](/features/label-placeholders.md).
