---
type: Vendor
title: DeepSeek
description: Account balance from the DeepSeek balance endpoint with an API key, in a chosen currency, with an optional user-set balance tank.
tags: [api-key, vendors]
generated:
  by: claude/opus-5-5
  at: 2026-12-08T15:00:00Z
sources:
  - id: main
    title: lib/vendors/deepseek/main.js
    resource: lib/vendors/deepseek/main.js
  - id: parser
    title: lib/vendors/deepseek/parser.js
    resource: lib/vendors/deepseek/parser.js
  - id: balance
    title: lib/balance.js
    resource: lib/balance.js
  - id: adapter
    title: lib/vendors/deepseek/adapter.js
    resource: lib/vendors/deepseek/adapter.js
---

# Overview

Calls `https://api.deepseek.com/user/balance` with `DEEPSEEK_API_KEY`.[^main] Balance and credits only: no usage windows, so the shared `*_pct` and `*_elapsed` [placeholders](/features/label-placeholders.md) are `0` and the `*_reset` ones `-`.[^parser] Snapshot `CACHE_VERSION` is 3, bound to the key ([cache](/architecture/cache.md)); its reader also rejects a non-numeric balance.

# Balance currency

An account can hold a USD and a CNY balance, and the endpoint reports both. `deepseek-currency` picks the one shown: `auto` (the default) takes USD, or CNY when the account has no USD balance; `usd` and `cny` read that balance only, and an account without it is a schema error ("response had no USD balance"), never converted or swapped for the other one.[^parser] A port of upstream `DEEPSEEK_CURRENCY` (v1.58.0), as a setting because GSettings is the only config source here.

The snapshot records the choice it was read under (`selectedCurrency`, `null` for `auto`), and `main.js` rejects a cached one read under another choice, so a changed choice is fetched again and its failure never falls back to the other currency. The choice stays out of the cache `target` on purpose: the 429 backoff is scoped by that target, and the account is the same, so changing the currency must not lift a backoff.[^main] The descriptor lists the key in `refetchOn`, so the [controller](/architecture/lifecycle.md) fetches a polled DeepSeek as soon as the choice changes instead of at the next poll.

# Balance tank

The API reports only money left, so there is no bar. `deepseek-display-limit` (whole units of the currency shown, `0` = off) states how much was put in; with it set, `{session_pct}` and `{ds_pct}` carry the consumed share `(tank - balance) / tank`, clamped to 0..100, severity follows that share on the usual 50/75/90 scale instead of the money thresholds, and the card adds a "Balance tank" bar.[^balance][^parser] A port of upstream `src/balance.rs` without its `headline` choice: the panel shows whatever `bar-format` names. The tank is folded in by the adapter's `display()` after the cache, never stored, so changing it repaints without a fetch and leaves `CACHE_VERSION` alone.[^adapter]

Wired through the [vendor adapter](/architecture/vendor-adapters.md); failures follow the [fetch pipeline](/architecture/fetch-pipeline.md).
