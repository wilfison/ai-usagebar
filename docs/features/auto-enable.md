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
  - id: vendor-detection
    title: lib/vendor-detection.js
    resource: lib/vendor-detection.js
  - id: extension
    title: extension.js
    resource: extension.js
---

# The pass

No vendor is on by default, so a new install shows the ones in use, or the empty popup with its button to the preferences.

Every `enable()` runs one detection pass after the [secrets](/architecture/secrets.md) are read and before the first poll, which waits for it, so that poll already includes what the pass turns on. It looks at settings, env vars and whether a login file exists; the lookups of files are asynchronous, and a `disable()` meanwhile cancels them and nothing is written.[^auto-enable][^extension] It turns vendors on, never off. It runs again in the same session after a reset of every setting, below; passes never overlap.[^vendor-detection] Based on `plan` and `has_local_credentials` of upstream `src/detect.rs`.[^detect]

A vendor is probed only while it is off, is not in `detected-vendors` and its `<vendor>-enabled` was never written. So one the user turned off stays off, and so does one the pass turned on and the user then turned off.

# Two rules

`detectable` in the vendor's descriptor lists what the pass takes for its credential: `'key'`, `'login'` or both.[^detect]

- **Only a key** (Z.AI, OpenRouter, DeepSeek, Ollama, Moonshot, MiniMax, Mistral, Grok): one chance. After a pass the vendor is in `detected-vendors`, found or not, so one with no credential today is not turned on later, and a vendor a new release adds gets its chance on the first enable after the upgrade.
- **A login** (Anthropic, OpenAI, Kimi): looked for at every pass until it is found once, and only then recorded. Signing in to the CLI after installing the extension is enough. Unlike upstream, which gives these one chance too.

`detected-vendors` is kept in `VENDOR_IDS` order. The custom provider has no default credential to look for, so it is never detected.

# The first pass after an upgrade

Anthropic, OpenAI, Z.AI and OpenRouter used to be on by default, and a pass recorded Kimi without looking for its login. `detect-revision` says which revision of the rules ran last (`DETECT_REVISION`, now 1). A pass that finds it at 0 first takes Z.AI, OpenRouter and Kimi out of `detected-vendors`, unless the user wrote their switch, and writes 1 at the end.[^detect] So for each of the four, on a new install or an old one:

| `<vendor>-enabled` | Credential | After the pass |
| --- | --- | --- |
| written by the user | any | as the user left it |
| never written | found | on |
| never written | none | off |

A Kimi turned on or off by hand is left alone too; any other is looked for by its login from then on.

# After a reset

"Reset all settings" turns every vendor off. It resets `detect-revision` last, and the change to 0 makes the [controller](/architecture/controller.md) read the keyring again and run a pass, so the vendors with a credential come back in the same session.[^vendor-detection] The switches the user had turned off are forgotten with the rest.

# What counts as a credential

Local only: no network, no cache read.[^detect]

- A key: the configured env var is set and non-empty, or the inline key or the one in the keyring is non-empty. A key listed in `keyring-secrets` that the keyring could not hand over (locked, or not answering yet at login) counts as well, or its vendor would be off for good.[^vendor-detection] The env var is read with the same `GLib.getenv` the fetch uses, so it sees the gnome-shell session environment, not a terminal's.
- A login: the file the fetch would read exists, at the configured path or the default one (`loginPath()` in `lib/config.js`). Its content is never read, so an expired login counts, and its card then says how to sign in again.
- Mistral is detected like the others. Upstream keeps it opt-in only; this port includes it on purpose.

A lookup that fails counts as no credential and does not stop the others, nor does a file with no answer in 3 s (a network mount), as the first poll waits for the pass; for a file it logs a warning, as a failed pass does. The vendors turned on are logged with `console.debug`; nothing is shown to the user.[^auto-enable]
