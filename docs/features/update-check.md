---
type: Behavior
title: Update check
description: The poll tick asks GitHub releases/latest once a day (an hour after a failure) and shows a popup link, plus one notification per version, when a newer tag exists.
tags: [distribution, http]
generated:
  by: claude/opus-5-5
  at: 2026-12-12T21:55:25Z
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
---

# Overview

`lib/update-check.js` is pure; `lib/update-store.js` does the IO.[^check] `UpdateItem.check(enabled)` in `ui/updateItem.js` runs at enable, on every poll tick and when `update-check-enabled` changes; it queries `https://api.github.com/repos/wilfison/ai-usagebar/releases/latest` only when the deadline stored in `<cacheRoot>/update_check` has passed (read from disk on the first tick, then kept in memory):[^store] 24 h after a success, 1 h after a non-2xx answer, an unparseable tag or a transport failure (network down, timeout), which the [HTTP layer](/architecture/http.md) reports as status 0 instead of throwing. Only an exception inside the check writes no deadline, so the next poll tick tries again. A deadline more than 24 h ahead (clock moved back) counts as due.

A tag newer than `version-name` in `metadata.json` shows a menu item below the action buttons (`ui/updateItem.js`) that opens the fixed `RELEASES_PAGE_URL`. The setting `update-check-enabled` turns off the request, the link and the notification. Besides the [provider status](/features/provider-status.md) pages, this is the only request the extension makes outside the vendors; see [overview](/overview.md) for distribution.

# Notification

The same check raises one desktop notification per version, through the shared `Notifier.deliver()` ([notifications](/features/notifications.md)); clicking it opens `RELEASES_PAGE_URL`, as the menu item does, and closes the overview and the message list.[^item]

- `updateToNotify()` compares the available version with `notified` in the state file, so a poll, a login, a panel move or a screen unlock does not repeat it, and only a version newer than the notified one fires again. A state file without the field (written by an older release) reads as nothing notified; `STATE_VERSION` stays 1.
- It is decided on every check, not only after a request: an update already known from the state file notifies without waiting for the next daily query.
- A panel move in the middle of saving `notified` leaves two items that both find the version unannounced; the `once` key passed to `deliver()` lets only the first show it.
- `notify-enabled` does not affect it: that switch is about usage.
- Locking the screen disables the extension, which removes its delivered notifications. One not seen by then is not sent again; the popup link stays.
