---
type: Component
title: Secrets and the keyring
description: Inline API keys and the custom extra headers live in the user's keyring (libsecret), with GSettings naming them; plain text only when there is no keyring.
tags: [pure-modules, gnome-shell]
generated:
  by: claude/opus-5-6
  at: 2027-01-02T17:06:12Z
sources:
  - id: secrets
    title: lib/secrets.js
    resource: lib/secrets.js
  - id: store
    title: lib/secret-store.js
    resource: lib/secret-store.js
  - id: controller
    title: lib/controller.js
    resource: lib/controller.js
  - id: reader
    title: lib/secret-reader.js
    resource: lib/secret-reader.js
  - id: source
    title: lib/vendor-source.js
    resource: lib/vendor-source.js
  - id: fields
    title: prefs/secret-fields.js
    resource: prefs/secret-fields.js
  - id: secret-rows
    title: prefs/secret-rows.js
    resource: prefs/secret-rows.js
  - id: json-editor
    title: prefs/json-editor.js
    resource: prefs/json-editor.js
  - id: store-test
    title: tests/lib/secret-store.test.js
    resource: tests/lib/secret-store.test.js
---

# Overview

A GSettings string is plain text in dconf, readable by any process of the user and printed by `dconf dump`. So the settings that hold a secret keep it in the user's keyring (the Secret Service, through libsecret) instead, and GSettings only names which ones are there (`keyring-secrets`).[^secrets] Without a keyring everything works as before, in plain text, and the preferences say so.

The secrets are what each vendor descriptor lists in `META.secrets`: every inline `<id>-api-key`, `openrouter-management-key` and `custom-extra-headers`.[^secrets] Anthropic and OpenAI read the CLIs' own credential files and have none. `tests/lib/vendors/meta.test.js` checks each listed key against the schema.

# Which place to prefer

1. **The keyring**: encrypted on disk, and only read while the session is unlocked.
2. **An environment variable**: out of dconf, but every app the shell opens inherits it and, set in `~/.config/environment.d/`, so do the systemd user services; that file is plain text too. For a key a tool already needs in the environment.
3. **Plain text in dconf**: only what is left without a keyring. Any process of the user reads it, and it ends up in a `dconf dump` kept as a backup.

This is what to recommend, not the order a key is looked up in, where the variable wins (below).

# Reading

`secretSettings(settings, secrets)` wraps the settings so `get_string()` of a secret key answers the keyring value when the setting itself is empty; `readConfig()`, the adapters, `resolveApiKey()` and auto-enable read through it unchanged.[^secrets] A non-empty setting wins: it is the newer write (the plain-text fallback, or `dconf write`).

The order for a key is therefore: its environment variable, then a non-empty setting, then the keyring.

The keyring is asynchronous and `readConfig()` is not, so the [controller](/architecture/controller.md) keeps the values in memory only, in its `SecretReader`.[^reader] `start()` reads them before the first poll (once more if one changes during that read), and again when `keyring-secrets` or `keyring-revision` changes.[^reader][^controller] `autoEnable()` runs after that read, so a key kept in the keyring counts as a credential; one listed but not read (`isUnread()`) does too. `start()` waits for it.

# A changed key

A key that is saved, replaced or deleted, in either place, fetches its vendor at once, so the card answers whether the key works. What counts is the value, not the signal: `SecretReader.takeChanged()` names the secrets that read differently since its last call, a locked one apart from a missing one.[^reader] One write of the preferences makes up to three signals (`keyring-secrets`, `keyring-revision` and the setting being cleared) and gives one fetch, and the migration below gives none. It names nothing while a read of the keyring is in flight: a key may have left GSettings before its keyring copy is read, and would pass for a deleted one. Another name in `<secret>-env` fetches too. Which vendors are fetched is in the [controller](/architecture/controller.md). The cache is bound to the key, so a replaced one never shows the old account's reading, and the pause after a 429 still holds for the same key.

# Never a prompt

`lib/secret-store.js` is the only `gi://Secret` user, and it never unlocks.[^store] `lookup()` searches with `LOAD_SECRETS` and without `UNLOCK`, and reports a locked item as `locked`; `password_lookup()` is not used, as it raises the unlock dialog. `store()` and `clear()` first check that the default collection exists and is unlocked (`Collection.for_alias`): writing to a missing one asks to create a keyring, to a locked one to unlock it. Both behaviors were seen against gnome-keyring 50 in a D-Bus session of its own; `tests/lib/secret-store.test.js` runs the store against a real gnome-keyring that way, and is skipped where there is none.[^store-test] libsecret is imported lazily, so a system without its typelib (`gir1.2-secret-1` on Debian and Ubuntu) reads as no keyring.

States: `ok`, `locked` (the default collection is locked), `unavailable` (no typelib, no Secret Service, or no default collection).

KWallet and KeePassXC implement the same Secret Service API but were not tested.

# Locked keyring

A vendor whose secret was read as locked, with no environment variable set in its place, fails with `keyring-locked` ("Keyring is locked. Unlock it to read the API key.") and sends nothing; a vendor faked by the dev overrides is not stopped.[^source] A read the keyring cannot settle (locked, or the Secret Service not answering yet at login) keeps the value already read, if any, and is retried on each poll tick, so unlocking the keyring brings the card back at the next poll, also of a vendor outside the poll set.[^controller] A read that lands after a newer one is dropped.[^reader]

# Migration

On every enable, before the first read, `migrateSecrets()` moves each secret still in plain text into the keyring: stored, read back and compared, listed in `keyring-secrets`, and only then cleared from GSettings.[^secrets] With no keyring, a locked one, or any failure the value stays where it was and is used from there; the next enable tries again. It is idempotent, and a value written again over a moved one replaces the keyring copy. There is no way back: a downgrade finds the keys gone from dconf.

# Preferences

The prefs window keeps the secret fields through one `SecretFields` (`prefs/secret-fields.js`) instead of binding them to GSettings.[^fields] The key comes first and the name of its environment variable below it (`secretRows()` in `lib/prefs-rows.js`). That name is checked (`envNameProblems()`) and saved by an apply button: the field used to come first and take anything, so a key pasted there ended in plain text in dconf, and each letter typed would be fetched as the name of another variable. A name made of a key with no other character than letters, digits and `_` still passes. A wrong name saved by an older version stays, marked, until it is corrected. A key row, and the extra headers editor once its text is valid, save after a short pause in typing. Writes run one at a time, as each edits the `keyring-secrets` list. Closing the window does not wait for them: the application is held until they are written. A keyring write lists the key, clears the setting and bumps `keyring-revision`, which the running extension watches; a field follows a change made elsewhere (a reset, another window) unless it has a write waiting. A refused write after the window is gone is not taken for a missing keyring, so it never falls back to plain text. A window opened with no keyring shows a banner over every page, "No keyring available: API keys are stored as plain text in dconf." (`keyringBanner()`), and a key refused later by a keyring that worked shows "The keyring refused an API key, which is now stored as plain text in dconf." until the keyring takes it (`onRefused()`). One opened with a locked keyring shows "The keyring is locked: API keys cannot be shown or changed. Unlock it and open this window again.": the state is read once per window. With no keyring, or a write it refuses, the value goes to GSettings and the row shows a warning icon; the custom extra headers editor says the same under it when it is opened with no keyring.[^json-editor] A locked keyring leaves the field read-only with a lock icon.[^secret-rows] "Reset all settings" drops pending writes and clears the keyring copies before resetting the keys; copies a locked keyring keeps stay listed in `keyring-secrets`, so none is left behind unnamed.

The custom provider's URL is not a secret: it stays in GSettings, as with a locked keyring a provider without a key would stop working, and a token in its query is stored in plain text. The custom page says so while the URL has a query.

# Removing them

The items carry the schema `org.gnome.shell.extensions.ai-usagebar` and an attribute `key` (the setting name), labeled `AI Usage Bar: <key>`. An extension has no uninstall hook, so they stay after removal; `secret-tool clear key <name>` or the Passwords and Keys app removes them.
