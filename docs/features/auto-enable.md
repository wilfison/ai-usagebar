---
type: Behavior
title: Auto-enable
description: On enable(), a vendor whose key or login is on this machine is turned on by itself; one the user turned off never comes back.
tags: [vendors]
generated:
  by: claude/opus-5-6
  at: 2027-01-02T18:00:00Z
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

# The pass

Every `enable()` runs one detection pass after the [secrets](/architecture/secrets.md) are read and before the first poll, which waits for it, so that poll already includes what the pass turns on. It looks at settings, env vars and whether a login file exists; the lookups of files are asynchronous, and a `disable()` meanwhile cancels them and nothing is written.[^auto-enable][^extension] It turns vendors on, never off. Based on `plan` and `has_local_credentials` of upstream `src/detect.rs`.[^detect]

A vendor is probed only while it is off, is not in `detected-vendors` and its `<vendor>-enabled` was never written. So one the user turned off stays off, and so does one the pass turned on and the user then turned off.

# Two rules

`detectable` in the vendor's descriptor lists what the pass takes for its credential: `'key'`, `'login'` or both.[^detect]

- **Only a key** (Z.AI, OpenRouter, DeepSeek, Ollama, Moonshot, MiniMax, Mistral, Grok): one chance. After a pass the vendor is in `detected-vendors`, found or not, so one with no credential today is not turned on later, and a vendor a new release adds gets its chance on the first enable after the upgrade.
- **A login** (Anthropic, OpenAI, Kimi): looked for at every pass until it is found once, and only then recorded. Signing in to the CLI after installing the extension is enough. Unlike upstream, which gives these one chance too.

`detected-vendors` is kept in `VENDOR_IDS` order. The custom provider has no default credential to look for, so it is never detected.

A Kimi of an install older than the second rule was recorded by the first one, with or without a key, so its login is not looked for there.

# What counts as a credential

Local only: no network, no cache read.[^detect]

- A key: the configured env var is set and non-empty, or the inline key or the one in the keyring is non-empty. The env var is read with the same `GLib.getenv` the fetch uses, so it sees the gnome-shell session environment, not a terminal's.
- A login: the file the fetch would read exists, at the configured path or the default one (`loginPath()` in `lib/config.js`). Its content is never read, so an expired login counts, and its card then says how to sign in again.
- Mistral is detected like the others. Upstream keeps it opt-in only; this port includes it on purpose.

A lookup that fails counts as no credential and does not stop the others; for a file it logs a warning, as a failed pass does. The vendors turned on are logged with `console.debug`; nothing is shown to the user.[^auto-enable]
