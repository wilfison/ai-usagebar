---
type: Behavior
title: Auto-enable
description: On enable(), API-key vendors with a local key are turned on once, the first time the extension sees them; a vendor the user turned off never comes back.
tags: [vendors]
generated:
  by: claude/opus-5-5
  at: 2026-12-05T16:00:00Z
sources:
  - id: detect
    title: lib/detect.js
    resource: lib/detect.js
  - id: auto-enable
    title: ui/autoEnable.js
    resource: ui/autoEnable.js
  - id: extension
    title: extension.js
    resource: extension.js
---

# One chance per vendor

Every `enable()` runs one detection pass before the indicator is built, so the first poll already includes what it turns on. It reads only env vars and settings, so it is synchronous and quick.[^extension] A port of `plan` and `has_local_credentials` from upstream `src/detect.rs`.[^detect]

- `detected-vendors` (a string list, empty by default) holds every vendor id already considered. Only vendors not in it, and currently off, are probed.
- A vendor found with a credential gets `<vendor>-enabled = true`; nothing is ever turned off. Afterwards every detectable vendor is recorded, found or not, in `VENDOR_IDS` order.
- So a vendor the user turns off after it was turned on stays off, a vendor with no credential today is not turned on later, and a vendor a new release adds gets its one chance on the first enable after the upgrade. Existing installs also go through one pass on the first enable after the upgrade that brought this feature; a vendor whose `<vendor>-enabled` the user already set to `false` counts as considered then, so it stays off.[^auto-enable]
- Only the API-key vendors are considered, those whose descriptor sets `detectable`. Anthropic and OpenAI are on by default, so a pass could only ever re-enable one the user turned off; the custom provider has no default credential to look for.[^detect] Upstream also probes OAuth files; the pass here is synchronous and reads no file, so a [Kimi Code login](/vendors/kimi.md) alone does not turn Kimi on.

# What counts as a credential

Local only: no network, no file, no cache read.[^detect]

- API-key vendors (Z.AI, OpenRouter, DeepSeek, Kimi, Ollama, Moonshot, MiniMax, Mistral, Grok): the configured env var is set and non-empty, or the inline key is non-empty. The env var is read with the same `GLib.getenv` the fetch uses, so it sees the gnome-shell session environment, not a terminal's.
- Mistral is detected like the others. Upstream keeps it opt-in only; this port includes it on purpose.

An env lookup that fails counts as no credential and does not stop the others; a failed pass only logs a warning. The vendors turned on are logged with `console.debug`; nothing is shown to the user.[^auto-enable]
