---
type: Behavior
title: Notifications
description: lib/notify.js decide() fires each usage window once at the threshold, each banked reset 48 h before expiry and each weekly window once when it will reset mostly unused, with dedupe state saved before delivery.
tags: [pure-modules, cache]
generated:
  by: claude/opus-5-6
  at: 2026-12-25T18:17:00Z
sources:
  - id: notify
    title: lib/notify.js
    resource: lib/notify.js
  - id: unused
    title: lib/unused-quota.js
    resource: lib/unused-quota.js
  - id: notifier
    title: ui/notifier.js
    resource: ui/notifier.js
  - id: mood
    title: lib/mood.js
    resource: lib/mood.js
  - id: readme
    title: README.md
    resource: https://github.com/wilfison/ai-usagebar/blob/main/README.md
---

# Rules

`decide()` in `lib/notify.js` is pure and runs only after a **fresh** fetch.[^notify] Its inputs come from the adapter's `notifyRows` (one `{key, label, percent, resetsAt}` per window, plus `windowMs` when the window has a known length) and `resetCredits` (`{title, expiresAt}`).

- A window fires once at the threshold (default 97%).[^readme]
- It re-arms when usage drops below threshold minus 7; at a threshold of 7 or less, below that bound there is only 0%, so it re-arms at 0%. When its reset moves more than 90 minutes later than the latest one recorded, it counts as a new window: still over the threshold, it fires again on that same fetch. Inside the hysteresis band it re-arms at once, so the next crossing fires even if that reading states no reset. The tolerance keeps jitter and a window sliding between fetches from re-firing. The latest reset is followed on every fetch that does not re-arm, also below the threshold inside the hysteresis band, so a window that slides while usage hovers near the threshold never adds up to a new one.
- A reset credit fires once, 48 h before it expires.

The body gives the reset or the expiry as a countdown and a clock, through `resetClock()`: the time alone on the same local day, the date and the time on another ("resets 3d 4h (Jun 11, 03:04)").

# Unused weekly quota

With `unused-alert-enabled` on (the default) and `notify-enabled` on, `decide()` also asks `lib/unused-quota.js` whether a weekly window will reset with much of its quota unused, a port of the `urgent` figure of upstream `src/recommendation.rs`.[^unused]

- Only rows with a `windowMs` within a day of 7 days and a future reset count; with several (Claude's week and Sonnet week), the most used binds. Upstream falls back to the longest window of at least a day; this port looks at weekly windows only.
- The cycle pace is `used / max(elapsed, 24 h)` per hour. The recent pace is the slope of the window's [usage trend](/features/usage-trend.md) over the last 3 hours plus the current reading; the chain restarts on a drop or a gap over 30 minutes and must cover 30 minutes. It weighs up to 0.75 (full at 3 hours covered) for the next 24 hours; the cycle pace covers the rest. With `usage-trend` off there is no recent pace.
- An untouched week (0% used) never alerts: it is a vendor not in use rather than quota about to be lost (upstream still ranks it).
- `unused = clamp(100 - used - projected, 0, 100 - used)`; it fires when the reset is at most `unused-alert-hours` away (default 24, 1 to 168) and `unused >= max(unused-alert-percent, 5)` (default 50).
- Once per window: the entry `<vendor>::unused` (one per vendor, so a change of binding window mid-week does not repeat it) keeps the reset and fires again only when the reset moves more than 90 minutes later, so reset jitter does not repeat it. It shares the `.notified` state with the other rules; `version` stays 2.

The indicator passes the trend as it was before this reading (it records the new sample after notifying).[^notifier] Text: "Claude: weekly quota will reset unused", "62% projected unused, resets in 18h (Fri 14:00)".

# Click and sound

A click on a usage notification, on its banner or in the calendar's list, opens the popup with its vendor active and expanded: the notifier calls `onOpenVendor(id)`, which `extension.js` hands to the indicator of that moment (a panel move rebuilds it), and `Indicator.openOn(id)` does the rest. A vendor turned off in the meantime opens the popup on the active one.

The sound is the `sound` of the notification (`MessageTray.Sound`), carried by one of a delivery alone, the first critical one or else the first, so a lot makes one sound. The shell plays it as it shows the banner, so there is none in Do Not Disturb, where a notification only joins the list. One of critical urgency (a window at 100%) still gets its banner and its sound there, by a rule of the shell.[^notifier]

# Icon

Each notification shows the mascot of `icons/` in colour. Its mood comes from the usage of the window the notification is about, through `moodFor()` in `lib/mood.js`: the bands of `severityFor()`, plus `broken` at 100%.[^mood] At the default threshold that is `sparking` or `broken`; a lower one also gives the milder moods. A notification with no `mood` (reset credits, the update check) shows the happy mascot, and the tray source uses its symbolic version.[^notifier]

# State

The dedupe state is JSON (`version: 2`) in the vendor's `.notified` sidecar in the [cache](/architecture/cache.md), saved **before** delivery. Delivery is `deliver(notifications, {save, onActivate, actions, once})` in `ui/notifier.js`, the one path to the message tray: it awaits `save()`, shows each `{title, body, urgency, mood}` with one sound for all; a failed save throws and nothing is shown. A `once` key is shown at most one time while the extension is enabled. The [update check](/features/update-check.md) uses it too, with its own state, a click action and `actions`, a list of `{label, onActivate}` added as buttons with `addAction()` (a button destroys the notification without `activated`); usage notifications have none. The notifier is owned by the extension rather than the indicator, so a panel move keeps delivered notifications; nothing is delivered once it is destroyed, even mid-write. A vendor notifies only while it is polled or when "Refresh all" fetched it ([panel and popup](/architecture/panel-and-popup.md)), only with `notify-enabled` on, and only for a fresh (not stale, not cached) result. With the desktop widget on (`desktop-widget`) every enabled vendor is polled, so every one can notify, the ones [auto-enable](/features/auto-enable.md) turned on included.
