---
type: Vendor
title: Moonshot
description: Moonshot (Kimi API platform) account balance by region, with an optional user-set balance tank.
tags: [api-key, vendors]
generated:
  by: claude/opus-5-6
  at: 2027-01-02T16:55:53Z
sources:
  - id: main
    title: lib/vendors/moonshot/main.js
    resource: lib/vendors/moonshot/main.js
  - id: parser
    title: lib/vendors/moonshot/parser.js
    resource: lib/vendors/moonshot/parser.js
  - id: adapter
    title: lib/vendors/moonshot/adapter.js
    resource: lib/vendors/moonshot/adapter.js
---

# Overview

The pay-as-you-go balance of a Moonshot API account (the platform behind the Kimi models), not the Kimi Code subscription that the [Kimi](/vendors/kimi.md) vendor reads. Off by default; key from `MOONSHOT_API_KEY` or the prefs.[^adapter] A port of upstream `src/moonshot/`; not checked live against the API.

Calls `GET {base}/v1/users/me/balance` with a Bearer key. `moonshot-region` picks the host and so the currency: `global` is `api.moonshot.ai` in USD, `cn` is `api.moonshot.cn` in CNY.[^main] It is in `refetchOn`, so another region is fetched at once.

# Parsing

The API answers HTTP 200 even on failure, so a body without `status: true` and `code: 0` is a schema error, never a zero balance. `available_balance`, `voucher_balance` and `cash_balance` must all be finite numbers; cash may be negative (a debt).[^parser]

# Cache

The snapshot stores a target (`balance URL|currency|key:` plus an FNV-1a fingerprint of the key, never the key); a cache written for the other region or another key is discarded, both as a fresh answer and as a stale fallback, so a CNY figure is never shown as USD.[^parser][^main] `CACHE_VERSION` is 2: the snapshot names the amount `balance`, as DeepSeek's does, so both share the tank and the card; a version 1 cache is fetched again once.

# Display

Severity is critical once the balance is 0 or less (inference is blocked, and the card says so); otherwise the money scale shared with DeepSeek (`balanceSeverity()`), CNY scaled. `moonshot-display-limit` sets a balance tank exactly as for [DeepSeek](/vendors/deepseek.md): a consumption bar, `{session_pct}`/`{mns_pct}` and severity from the consumed share.[^parser][^adapter] Tokens are listed in [label placeholders](/features/label-placeholders.md).
