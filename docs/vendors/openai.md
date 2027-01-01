---
type: Vendor
title: OpenAI (Codex)
description: 5h and weekly Codex usage from the ChatGPT backend, using the Codex CLI OAuth credentials.
tags: [oauth, vendors]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T19:23:41Z
sources:
  - id: main
    title: lib/vendors/openai/main.js
    resource: lib/vendors/openai/main.js
  - id: section
    title: lib/vendors/openai/section.js
    resource: lib/vendors/openai/section.js
  - id: limits
    title: lib/vendors/openai/limits.js
    resource: lib/vendors/openai/limits.js
---

# Overview

Reads `~/.codex/auth.json` (OAuth) and calls `https://chatgpt.com/backend-api/wham/usage`, plus `wham/rate-limit-reset-credits` when reset credits are available (an optional detail whose failure never reaches the user); the token refresh goes to `https://auth.openai.com/oauth/token` (`lib/oauth/openai.js`, JWT helpers in `lib/oauth/jwt.js`).[^main] The refreshed tokens are merged into the file under the same two guards as [Anthropic](/vendors/anthropic.md)'s: an unreadable file falls back to the object read at the start of the fetch, and a file holding a newer refresh token is left alone. A symlinked file is written through the link, as there. A token endpoint that rejects the stored refresh token with a 4xx other than 408 and 429 (401 `refresh_token_reused`, 400 "Refresh token expired") does not stop the fetch: its error is cleared and the usage request goes out with the current access token, as for [Anthropic](/vendors/anthropic.md). A 408, 429 or 5xx still stops before usage, as a plain HTTP error: the login may be fine, so the card does not ask to sign in again.[^main]

Shows 5h and weekly usage, code review, credits (a count, not dollars, kept as a number in the snapshot) and banked resets.[^section] A Business account can also report its own spending cap (`spend_control.individual_limit`): an *Individual limit* row with the share used and its reset, no pace, as the cap has no window length. It counts in the severity, the peak, the [notifications](/features/notifications.md) and the [usage trend](/features/usage-trend.md) like a window; upstream leaves it out of its notifications, but here every popup window row is a notify row, which the trend line matches on. With no 5h or 7d window it replaces the "no usage windows" row and fills `{session_pct}` / `{session_reset}`, so the default label shows it. A share over 100 reads 100. A negative or non-numeric one is dropped beside any other reading (a window, code review, a named limit), which it never costs, and is a schema error when the cap is the account's only reading. Credits stated with no balance to show are hidden.[^section] Snapshot `CACHE_VERSION` is 6, bound to the ChatGPT user and workspace, so a new `codex login` never shows the previous account's usage while a token refresh keeps the cache ([cache](/architecture/cache.md)). While `status.openai.com` flags Codex in ChatGPT Desktop or Login, the card carries the [provider status](/features/provider-status.md) mark.

# Beside the main limit

The usage response also lists named limits (`additional_rate_limits`: a reserved pool, a model's own allowance) and per-model availability (`model_usage`). Either can stop a request while the main windows read low, so the card shows them, as upstream does since v1.11.0:[^limits]

- a named limit adds one row per window it has, titled with the API's name (`limit_name`, else `metered_feature`) and `(5h)` or `(7d)`, after code review. Its windows go through the main limit's reader, so the duration decides which is which. An entry with no name or no window, or one that reader refuses, is left out and never costs the main reading. Unlike upstream the rows carry the pace, as every window with a known length does here;
- a model with `available: false` adds a red row with its name and `Back in <countdown>` when `available_at` is in the future, else `At capacity`. A model that states nothing is not listed.

Neither counts toward the panel's peak, the severity or the notifications, as upstream. `{oai_extra_limits}` and `{oai_unavailable_models}` put them in a label ([label placeholders](/features/label-placeholders.md)).

Wired through the [vendor adapter](/architecture/vendor-adapters.md); failures follow the [fetch pipeline](/architecture/fetch-pipeline.md).
[^limits]: [lib/vendors/openai/limits.js](../../lib/vendors/openai/limits.js)
