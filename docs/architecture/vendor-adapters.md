---
type: Component
title: Vendor adapters
description: The indicator drives every vendor through one uniform Adapter; each vendor is a directory with adapter, main, parser and section modules.
tags: [vendors, pure-modules]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T20:27:51Z
sources:
  - id: new-vendor
    title: tools/new-vendor.py
    resource: tools/new-vendor.py
  - id: registry
    title: lib/vendors/registry.js
    resource: lib/vendors/registry.js
  - id: adapter-common
    title: lib/vendors/adapter-common.js
    resource: lib/vendors/adapter-common.js
  - id: vendors-js
    title: lib/vendors.js
    resource: lib/vendors.js
  - id: meta-test
    title: tests/lib/vendors/meta.test.js
    resource: tests/lib/vendors/meta.test.js
  - id: window-common
    title: lib/vendors/window-common.js
    resource: lib/vendors/window-common.js
  - id: balance-common
    title: lib/vendors/balance-common.js
    resource: lib/vendors/balance-common.js
---

# Overview

The indicator never branches per vendor. `lib/vendors/registry.js` maps a vendor id to an `Adapter` in `ADAPTERS`,[^registry] and the indicator calls `getAdapter(id)` (which throws for an unknown id: ids come from `enabledVendors()`, and another vendor's adapter would read that vendor's credentials) and drives it generically. The adapter carries `id` (also its cache directory), `icon`, `fetchSnapshot`, `peakUsage`, `severity` (by default the peak's; the balance vendors OpenRouter, DeepSeek, Moonshot and Grok export their own), `placeholders`, `notifyRows`, `resetCredits` (none unless the parser exports it: Anthropic and OpenAI), `buildSection`, `display(snapshot, config)` (identity by default; the indicator applies it to each shown result through `displayResult()`, so display-only settings like a balance tank never reach the cache), and optionally `fakeSnapshot`. What only some vendors have is declared as a capability rather than asked for by id, with a default in `vendorAdapter()`: `errorText(res, _)` (the shared table plus the vendor's own `errorTexts`, which the adapter also puts in the section `ctx` for `closingRows()`: Mistral's `billing-permission`), `errorPlan(res, _)` (the plan title of a failed card: Anthropic reads it from the credentials), `statusPage` (Anthropic and OpenAI, see [provider status](/features/provider-status.md)), `contextSessions` and `activityDir` (Anthropic, see [context monitor](/features/context-monitor.md)), `shortCode(config)` (the panel badge's letters: the parser's `VENDOR_SHORT`, or the custom provider's derived from its name). `vendorAdapter()` reads all of the parser's part from the parser module under those fixed names, so an `adapter.js` only names what differs.[^adapter-common]

# The module quad

Each vendor lives in `lib/vendors/<vendor>/`:

| Module | Role | Purity |
| --- | --- | --- |
| `meta.js` | The descriptor `META`: `label`, icon (`genericIcon`, and `brandColor` when its mark has a colour), `named(config)`, `dashboardUrl` (the page with the account's usage, a literal https address or `{global, cn}` for a vendor with regions, plus `auto` when it has an automatic one, read through `vendorDashboardUrl(id, config)`; left out when there is none), `detectable` (what [auto-enable](/features/auto-enable.md) takes for its credential: `'key'`, `'login'`), `config(reader)` (its `readConfig().vendors` entry), `prefs(_)` (its preferences groups), `secrets` and `refetchOn` (the keys whose change makes the shown reading wrong, so the controller fetches the vendor at once). `lib/vendors.js` lists the twelve in gschema enum order, and the label list, `readConfig()`, the prefs pages and auto-enable all derive from that one list | Pure, imported by the prefs process too |
| `adapter.js` | Wires the others with `vendorAdapter()`;[^adapter-common] `apiKeyFetch()` / `guardedFetch()` turn a credential resolution error into the standard error result (the custom adapter uses neither: its key is optional). The environment is read through the `getenv` the indicator puts in the fetch `ctx` (`envOf()`) | No `gi://` of its own; imports `main.js`, so the whole registry loads under `gjs -m` |
| `main.js` | `fetchSnapshot`, a call to `runFetch()` (see [fetch pipeline](/architecture/fetch-pipeline.md)) with the vendor's request, parser and hooks | Cache and HTTP injected, tested against a temp cache; gi-bound only through `lib/oauth/` (Anthropic, OpenAI) |
| `parser.js` | The response parser (`parseUsage` in most vendors, with vendor arguments; `parseEnvelope`, `parseBalance`, `parseCredits`/`parseKey` elsewhere), `peakUsage` (plus `severity` for the balance vendors), `placeholders(snapshot, ctx)` (the adapter adds `icon` and `vendor_short`, from the two constants), `notifyRows(snapshot, ctx)`, `resetCredits` where the vendor has reset credits, the cache `codec` (`targetedCodec()`, with a validator where the reader checks what it read; OpenRouter, bound to a second target, keeps its own `snapshotToCacheJson` / `parseCacheJson`), `ICON`, `VENDOR_SHORT` | Pure |
| `readings.js` (only where `parser.js` would grow too long) | What is read from a snapshot rather than from the response: `peakUsage`, `placeholders`, `notifyRows`, `resetCredits`. The adapter merges it into the parser: `parser: {...parser, ...readings}` | Pure |
| `section.js` | `buildSection(snapshot, meta, ctx)` returns an ordered list of typed rows | Pure |
| `windows.js` | Only in a vendor with usage windows (Z.AI, Kimi, Ollama Cloud, MiniMax, Mistral, OpenAI): the `WINDOWS` table, one entry per window with its snapshot `key`, icon, `label` and, where it applies, placeholder `name`, shared `session` / `weekly` key and fallback length | Pure |

The three take one render context, `ctx = {now, theme, _, ngettext}` (`renderCtx()` in `section-common.js` gives the defaults, and the adapter applies it, so a caller passes only what it has); the row helpers (`windowRows()`, `closingRows()`, `balanceSection()`, `windowRow()`) take the same object, so adding a field touches no signature.[^adapter-common]

Shared helpers stay flat in `lib/vendors/`: `fetch-common.js` (`runFetch()`, `vendorFetch()`), `redact.js`, `oauth-authorize.js`, `parse-common.js` (`SchemaError`, JSON decode, `parseInstant`, window lengths), `placeholder-common.js`, `section-common.js` (`windowRow()`, `pacedWindowRow()`, `closingRows()`, `noWindowsRow()`), `error-text.js` (`errorText()`, `httpErrorRow()`), `pace-text.js` (`paceFields()`), `snapshot-cache.js`, `window-common.js` and `balance-common.js`. The OAuth refresh the CLIs share is `lib/oauth/refresh.js`; `lib/oauth/dir-lock.js` is the lock of a credentials file whose CLI takes one (Kimi Code). What modules outside `lib/vendors/` also use lives in `lib/`: `fetch-error.js` (the error shape and codes, `errorResult()`, `loading()`), `key-fingerprint.js` and `json.js` (`isObject()`, `parseJsonObject()`).

A window used to be listed once per consumer (popup rows, notifications, peak, placeholders), each with its own keys and labels. `window-common.js` reads the vendor's `WINDOWS` table instead: `windowRows()`, `windowNotifyRows()`, `windowPeak()` and `windowPlaceholders()`.[^window-common] A label is a function of the translator (`_ => _('Weekly')`), so the literal stays inside `_()` for xgettext. What used to differ silently between vendors is now an option at the call: `skipZero` (Z.AI, MiniMax and Mistral leave a 0% window out of the peak, so an all-zero peak has no reset; Kimi, Ollama Cloud and OpenAI keep it), `missing` / `sharedMissing` (required, one of `Missing.BLANK` / `Missing.ZERO` in `placeholder-common.js`, see [label placeholders](/features/label-placeholders.md)) and `needsReset` (MiniMax notifies only windows that state a reset). Kimi and OpenAI fill their window tokens through it too; a window may name its own `suffixes` in the table, as Kimi's monthly pool does (`['pct', 'reset']`, it has no pace); Mistral still writes `placeholders()` by hand, as its budgets have no pace, and Anthropic has no table (scoped windows and extra usage).

The vendors that report money left share `balance-common.js`: the money scale `balanceSeverity()`, the `finiteField()` cache check, `sharedBalancePlaceholders()` for the windowless `session_*` / `weekly_*` tokens (OpenRouter too) and `balanceSection()`, the card of a `{balance, currency, tank?}` snapshot that DeepSeek, Moonshot and Grok fill with their own sub line and, the first two, a status row.[^balance-common]

The pure `section.js` builders produce already-translated rows; the renderer maps row kinds to St widgets inside the vendor's card and owns no prose: one builder per kind in `ui/cardRows.js` (`window`, `gauge`, `text`, `group-heading`, `grouped`, `http-error`, `footer`), laid out by `VendorCard` in `ui/vendorSection.js`, which also reads `spacer`; the section `title` becomes the plan beside the vendor name. See [panel and popup](/architecture/panel-and-popup.md). See [i18n](/development/i18n.md).

# Adding a vendor

`tools/new-vendor.py ID Label SHORT` scaffolds an API-key vendor with windows from `tools/new-vendor/*.tmpl` and does steps 1 to 3 below (a `meta.js` with `config: r => r.keyed()` and one key group), plus the tests that pin the vendor list and a doc stub; what it leaves (the real parser, its payload tests, the icon, the docs, i18n) is printed at the end and marked `TODO`.[^new-vendor] The [contract test](/development/testing.md) covers the new adapter from the start.

1. Create `lib/vendors/<vendor>/` with `meta.js`, the quad (and `windows.js`), and register the adapter in `ADAPTERS`.
2. Import its `META` into `VENDORS` in `lib/vendors.js`,[^vendors-js] which `VENDOR_IDS` / `VENDOR_LABELS` are read from: **append last**, because the gschema enum ordinal and the prefs combo index follow that order.
3. Add the gschema keys, and `icons/<id>-symbolic.svg` or keep `genericIcon: true` in its `META`. The config entry and the prefs page come from `META.config` and `META.prefs` (see [preferences](/architecture/prefs.md)). A vendor the user names gets a `named(config)` reader there, which labels it and rebuilds its badges.

The gschema stays hand-written, since GNOME needs the XML. `tests/lib/vendors/meta.test.js` closes the gap: with a recording reader it checks that every key a descriptor reads or shows exists in the compiled schema with its type, that every `<id>-` key of the schema is read, that a vendor with a prefs spec shows every key it reads, and that each vendor directory has a descriptor of that id.[^meta-test] `tests/lib/vendors/registry.test.js` checks the adapter shape and the icon.

The current vendors are listed in [vendors](/vendors/).
