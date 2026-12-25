---
type: Component
title: Configuration
description: GSettings is the single source of truth, snapshotted by readConfig() into a plain object; active-vendor and primary-vendor are distinct keys.
tags: [pure-modules]
generated:
  by: claude/opus-5-5
  at: 2026-12-22T15:30:00Z
sources:
  - id: config
    title: lib/config.js
    resource: lib/config.js
  - id: vendors-js
    title: lib/vendors.js
    resource: lib/vendors.js
  - id: schema
    title: gschema
    resource: schemas/org.gnome.shell.extensions.ai-usagebar.gschema.xml
---

# Overview

All settings live in the gschema `org.gnome.shell.extensions.ai-usagebar`.[^schema] `readConfig(settings)` in `lib/config.js`[^config] snapshots them into a plain `ConfigSnapshot` (optional `''` keys become `null`) that all pure code reads, which keeps it testable. Raw key access is limited to the gi-bound edges: the indicator reads `primary-vendor` and writes `active-vendor`, `extension.js` watches `panel-box` / `panel-index` and binds `toggle-menu`, and the prefs pages bind keys directly.


`readConfig().vendors` is built from the vendor descriptors: each `META.config(reader)` in `lib/vendors/<id>/meta.js` reads its own keys through `vendorReader()`, which drops the `<id>-` prefix and offers the shared shapes (`keyed()` for enabled, env var and inline key; `tank()` for a balance tank; `optStr()` for a field where empty means unset).[^config][^vendors-js]

# active-vendor vs primary-vendor

- `primary-vendor` is the configured default.
- `active-vendor` is the scroll-selected or segment-clicked one whose popup section is expanded.
- Changing `primary-vendor` forces `active := primary`.

The pure resolution helpers live in `lib/config-resolve.js`: `normalizeActive`, `enabledVendors`, `cycleVendor`, `panelVendors`, `pollVendors`, `withPinned`, `resolveApiKey`. Their use is described in [panel and popup](/architecture/panel-and-popup.md).

# Updates

`readConfig().updateCheck` is `{enabled, install}`: `update-check-enabled` turns the daily [update check](/features/update-check.md) on, and `update-install-enabled` (default on) lets it offer an Update button that installs the latest release. `install` counts only while `enabled` is on. Both keys take the `updateCheck` effect of `settingsEffects()`, so either change re-runs `UpdateItem.check()` with the whole object.[^config]

# API keys

An API key is taken from its environment variable when set, otherwise from the key typed in preferences, which lives in the keyring rather than in GSettings when there is one (see [secrets and the keyring](/architecture/secrets.md); `readConfig()` reads it through `secretSettings()`); the variable names and the three OAuth credential paths (Claude, Codex and Kimi Code) are configurable (see [vendors](/vendors/)).
