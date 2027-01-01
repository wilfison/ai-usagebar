---
type: Behavior
title: Update check
description: The poll tick asks GitHub releases/latest once a day (an hour after a failure) and, when a newer tag exists, shows a popup item and one notification per version, which can install the latest release on a click.
tags: [distribution, http]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T19:27:56Z
sources:
  - id: check
    title: lib/update-check.js
    resource: lib/update-check.js
  - id: store
    title: lib/update-store.js
    resource: lib/update-store.js
  - id: item
    title: ui/updateItem.js
    resource: ui/updateItem.js
  - id: install
    title: lib/update-install.js
    resource: lib/update-install.js
  - id: installer
    title: lib/update-installer.js
    resource: lib/update-installer.js
  - id: io
    title: lib/update-io.js
    resource: lib/update-io.js
  - id: flow
    title: ui/updateFlow.js
    resource: ui/updateFlow.js
---

# Overview

`lib/update-check.js` is pure; `lib/update-store.js` does the IO.[^check] `UpdateItem.check({enabled, install})` in `ui/updateItem.js` runs at enable, on every poll tick and when `update-check-enabled` or `update-install-enabled` changes; it queries `https://api.github.com/repos/wilfison/ai-usagebar/releases/latest` only when the deadline stored in `<cacheRoot>/update_check` has passed (read from disk on the first tick, then kept in memory):[^store] 24 h after a success, 1 h after a non-2xx answer, an unparseable tag or a transport failure (network down, timeout), which the [HTTP layer](/architecture/http.md) reports as status 0 instead of throwing. Only an exception inside the check writes no deadline, so the next poll tick tries again. A deadline more than 24 h ahead (clock moved back) counts as due.

A tag newer than `version-name` in `metadata.json` shows menu items below the action buttons (`ui/updateItem.js`), picked by `updateView()` and labelled by `updateItemLabel()`:[^install] with installing allowed, *Update to X* (insensitive *Updating…* while an install runs, from here or from the notification) and *What's new*; once installed, the insensitive *Updated to X: log out to finish* until the next login, unless an even newer release is out, which brings *Update to Y* back; after a failure, *Update to X* again. Without it, the single *Update available: X*, which opens the fixed `RELEASES_PAGE_URL`. The items reread the version on disk on every check, when the popup opens and when an install they started ends. The setting `update-check-enabled` turns off the request, the link and the notification. Besides the [provider status](/features/provider-status.md) pages, this is the only request the extension makes outside the vendors, together with the download of the release zip and its `.sha256`, made only after a click on Update (below); see [overview](/overview.md) for distribution.

# Notification

The same check raises one desktop notification per version, through the shared `Notifier.deliver()` ([notifications](/features/notifications.md)); clicking it opens `RELEASES_PAGE_URL`, as the menu item does, and closes the overview and the message list.[^item] Before deciding, the item awaits `Updater.ready()`, so the first notification after enable already knows whether this copy can install itself, and asks `updateView()` what to show:[^install]

- `offer` (installing allowed): *A new version is ready to install.* with two buttons, **Update** and **What's new**, in that order.
- `link` (`update-install-enabled` off, a linked checkout, a system copy): the plain notification, *Click to open the release page.*, no buttons.
- `restart` or `none` (the newer version is already on disk, waiting for a log-out): nothing.

The callbacks belong to `UpdateFlow` (`ui/updateFlow.js`), built by the extension, not to the popup item, since a notification outlives the indicator.[^flow] What's new opens the page and closes the overview and the message list itself: a button destroys the notification without emitting `activated`. Update runs `Updater.install()`; success is told as *Updated to X* / *Log out and back in to finish.* (`once`: `updated:X`, X read back from disk), a failure as *Update failed*, whose click opens the release page. A download that `disable()` cancelled, or an install that ends after it, tells nothing.

- `updateToNotify()` compares the available version with `notified` in the state file, so a poll, a login, a panel move or a screen unlock does not repeat it, and only a version newer than the notified one fires again. A state file without the field (written by an older release) reads as nothing notified; `STATE_VERSION` stays 1.
- It is decided on every check, not only after a request: an update already known from the state file notifies without waiting for the next daily query.
- A panel move in the middle of saving `notified` leaves two items that both find the version unannounced; the `once` key passed to `deliver()` lets only the first show it.
- `notify-enabled` does not affect it: that switch is about usage.
- Locking the screen disables the extension, which removes its delivered notifications. One not seen by then is not sent again; the popup link stays.

# Install

`update-install-enabled` (on by default, needs the check on) lets the extension install the latest release itself. The rules are pure, in `lib/update-install.js`;[^install] the `Updater` in `lib/update-installer.js` does the work,[^installer] with its Gio and subprocess edges in `lib/update-io.js`.[^io]

- **Only a copy it owns.** `canSelfUpdate()` wants the extension directory to be exactly `<user data dir>/gnome-shell/extensions/ai-usagebar@wilfison` and neither a symlink nor a git checkout cloned in place (a `.git` inside, or one that cannot be ruled out). A system copy or a checkout keeps the plain link: `install --force` deletes the target first, which would wipe a checkout. The check runs once in `ready()` and again right before installing; a refusal is the `symlink` category.
- **Always the latest.** The zip comes from `releases/latest/download/`, never from the tag a notification named, so a release published since is the one installed.
- **Checked before it runs.** The `.sha256` (at most 4 KB) and the zip (at most 20 MB, 120 s) are fetched with `redirectHosts` and `maxBytes` ([HTTP layer](/architecture/http.md)). The zip's SHA256 must match the published one, and its root `metadata.json`, read from the zip's central directory and inflated with `Gio.ZlibDecompressor` (`RAW`), must carry our uuid, a version newer than the running one and no older than the one on disk (between an install and the log-out the disk is ahead, and a release taken back would be a downgrade) and, in `shell-version`, the major of the running shell (`Config.PACKAGE_VERSION`, passed in by the extension). `install --force` checks none of this and deletes the working copy first, so a release that dropped this shell would leave nothing that loads after the log-out; it is refused as `shell` instead, and the failure notification leads to the release page.
- **Installed by the shell's tool.** The zip goes into a fresh `GLib.Dir.make_tmp()` directory, then `gnome-extensions` (found in `PATH`) runs as `install --force <zip>`, with an explicit argv and no shell; the temp directory is deleted whatever happens, and the version on disk must then be the one checked in the zip.
- **One at a time.** `install()` always resolves, to `{ok: true, version}` or `{ok: false, reason}`, a short category (`symlink`, `http`, `too_large`, `checksum`, `zip`, `uuid`, `version`, `shell`, `no_binary`, `subprocess`, `verify`, `cancelled`, `error`) logged with the HTTP status, never a URL or a header. The promise in progress is module state, shared by every caller and instance, so a click after a screen lock joins the install still running.
- **disable()** cancels a download in progress (`cancelled`); a `gnome-extensions install` already started is left to finish.
- **Only after a log-out.** The shell does not reload the code of a running extension, so the new version runs from the next login; until then the version on disk is newer than the running one.

The trust model: the `.sha256` comes from the same release as the zip, so it catches a broken or cut download but authenticates nothing. Whoever can replace the zip can replace the hash. The [release](/development/release.md) workflow is therefore the root of trust: its publishing job runs no `npm`, its actions are pinned by SHA and it never replaces a published asset.

Releases are not signed, and the risk is accepted: whoever takes the GitHub account, or a token of it that can write, publishes a release with a higher version, and every installed copy runs it inside `gnome-shell` at the next click on **Update**, with access to the keyring and to the CLI logins. Immutable releases, rulesets and push protection on GitHub are partial barriers: the first two only stop a published release, its tag or `main` from being rewritten, and the last only known formats of secret from being pushed. None stops a new release. A signing key would live on the same machine as the `gh` token, at the cost of a manual step per release and a zip built outside CI. `SECURITY.md` says the same to users, and the button can be turned off (`update-install-enabled`).
