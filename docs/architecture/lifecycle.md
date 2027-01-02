---
type: Component
title: Extension lifecycle
description: enable() builds the Controller and the Indicator view and adds the view to the panel; disable() must release every resource it created.
tags: [gnome-shell]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T20:27:51Z
sources:
  - id: ext
    title: extension.js
    resource: extension.js
  - id: indicator
    title: ui/indicator.js
    resource: ui/indicator.js
  - id: widget
    title: ui/desktopWidget.js
    resource: ui/desktopWidget.js
  - id: place
    title: ui/widgetPlace.js
    resource: ui/widgetPlace.js
  - id: controller
    title: lib/controller.js
    resource: lib/controller.js
  - id: wake
    title: lib/wake-watch.js
    resource: lib/wake-watch.js
  - id: poller
    title: lib/vendor-poller.js
    resource: lib/vendor-poller.js
  - id: installer
    title: lib/update-installer.js
    resource: lib/update-installer.js
  - id: install
    title: lib/update-install.js
    resource: lib/update-install.js
  - id: flow
    title: ui/updateFlow.js
    resource: ui/updateFlow.js
---

# Overview

`extension.js` is small but owns nine things:[^ext]

- the [Controller](/architecture/controller.md) (`lib/controller.js`), built once with the settings and the shell parts it is given (timers, HTTP, cache, context scan, notifier): the config, the poll, every result and the state beside it;
- the `Indicator` (`ui/indicator.js`), the view: built in `_place()` with the controller, the panel box, an `openPreferences` callback, the extension path and `version-name`, then added to the panel at the configured box and index;
- the `DesktopWidget` (`ui/desktopWidget.js`), a second view, which exists only while `desktop-widget` is on. A small view of the extension's own, attached to the controller, creates or destroys it in `onRepaint`, not on the settings signal: by then the controller has applied the key and seeded the vendors that joined the poll set. It shares nothing with the Indicator (it has its own `Tooltip`), so a panel move leaves it alone;[^widget]
- the `Notifier` and the Soup session of the [HTTP layer](/architecture/http.md);
- the `Updater` (`lib/update-installer.js`) of the [update check](/features/update-check.md), with a Cancellable of its own: the indicator's dies on every panel move, and a click on a notification outlives the indicator. At enable it removes its leftover temp directories of a crash; what it may do is decided by the pure `lib/update-install.js`.[^installer][^install] Beside it, `UpdateFlow` (`ui/updateFlow.js`) holds what a click on a notification button does; `disable()` destroys it, so an install that ends later tells nothing;[^flow]
- the `toggle-menu` keybinding (`Super+U`), bound on the extension so it survives rebuilds;
- the `WakeWatch` (`lib/wake-watch.js`), which calls the controller's `wake()` when the machine is back (see below);
- the clock format: `_watchClockFormat()` hands the shell's `clock-format` to `lib/format.js` and repaints when it changes ([internationalization](/development/i18n.md));
- the `changed::panel-box` / `changed::panel-index` handlers. A panel item cannot change area in place, so a new position destroys and rebuilds the Indicator, once per main-loop turn even when both keys change. Only widgets go: the controller and its results stay, so the new view paints at once and nothing is fetched. `_place()` reads the position from the settings itself, as the controller applies the same change from an idle of its own.

The controller gets a `SecretStore` (`lib/secret-store.js`) and releases it on destroy. `start()`, after the first `_place()`, moves plain-text secrets into the keyring and reads them (see [secrets and the keyring](/architecture/secrets.md)), runs the [auto-enable](/features/auto-enable.md) pass on settings that see them, waits for it, then runs the first poll; a vendor auto-enable turns on joins the poll set through the settings change.

`disable()` removes the keybinding, disconnects its signals, puts the fixed clock and number format back, drops a pending rebuild, destroys the WakeWatch, the Indicator, the DesktopWidget, the Controller, the UpdateFlow and the Notifier, in that order, cancels the Updater's Cancellable and disposes the Soup session.

# Waking up

The poll timer is a GLib timeout, which does not count the time the machine sleeps, and a fetch that fails offline waits for the next tick. So after a suspend, or a spell without network, the panel kept an old reading for up to a whole `refresh-interval`. `WakeWatch` listens for two signals: `network-changed` of `Gio.NetworkMonitor` with the network available, and logind's `PrepareForSleep(false)` on the system bus (skipped while offline, as the network coming back follows; without a system bus only the network is watched).[^wake] A wake-up comes as a burst of them, so one call is made once they have been quiet for 5 s.

`Controller.wake()` then fetches only the late vendors of the poll set, which `VendorPoller.late()` picks: one with no result, still loading or that could not be reached (a fetch that failed offline with nothing cached), one last tried a whole interval ago, and one showing a stale reading, at most once a minute.[^poller] A recent reading and a plain error (a rejected login, an HTTP status) wait for their tick, so a network that flaps does not multiply the requests. The poll timer is left alone. Not checked live: neither signal can be raised in the headless shell.

# The release invariant

Everything created in `enable()` must be released in `disable()`: widgets, GLib timeout sources (`GLib.Source.remove`), signal handlers, the Soup session of the [HTTP layer](/architecture/http.md), and the Cancellable. Extension reviewers reject extensions that leak on disable. Two exceptions: an OAuth token refresh already sent, left to finish for at most 15 s ([HTTP layer](/architecture/http.md)), and a `gnome-extensions install` already started, which is not killed (half an extension would be left on disk); its shared promise lives in module state and settles after it.[^installer]

The discipline is split in two. The Controller's `destroy()` removes the poll timer, the scroll timer and the settings idle, disconnects its `changed` handler, cancels its Cancellable (every request and context scan) and releases the dev overrides' timers.[^controller] The Indicator's `_onDestroy()` releases the view: it runs on any destroy, from JS or from the shell tearing the panel down, detaches from the controller, and frees the re-render timer and the menu signal (`connectObject` / `disconnectObject`).[^indicator] It also closes an open popup without animation: the shell's own `destroy()` animates the close, and with an expanded card the popup was laid out again after being disposed, which logged two JS errors. Each part it builds under `ui/` owns its own too: `Tooltip` (the hover label shared by the footer and card buttons, with its timer), `PanelSegments` and `UpdateItem` (with the view's own Cancellable). The DesktopWidget's `destroy()` detaches from the controller and releases its `ShellScheme`, its `Tooltip` and its `WidgetPlace` (`ui/widgetPlace.js`), which holds the container in `global.window_group`, the position idle and the monitor, work area and restack signals.[^place] A new part that holds a source or a signal needs its own `destroy()` called from whichever of the two owns it.

# Settings effects

The controller collects keys changed in one main-loop turn (a reset, a prefs page writing two keys) and applies them once from an idle; the pure `settingsEffects(keys)` in `lib/settings-effect.js` asks for each effect at most once: `interval` (re-arm the poll timer, for `refresh-interval`), `updateCheck` (for `update-check-enabled` and `update-install-enabled`), `repaint` (the keys that only change how the desktop widget is drawn, `widget-*`: the new config is read and the views repaint, with no sync and no fetch) or `sync`: re-resolve the poll set, fetch only vendors that newly joined it (400 ms later when `active-vendor` alone changed, see [controller](/architecture/controller.md)) or whose descriptor lists a changed key in `refetchOn` (see [vendor adapters](/architecture/vendor-adapters.md)) or that have a status page when [provider status](/features/provider-status.md) is turned on, and repaint every section. `primary-vendor` is handled before it: it forces `active-vendor`, whose own change then lands here. Settings themselves are covered in [configuration](/architecture/config.md).
[^widget]: [ui/desktopWidget.js](../../ui/desktopWidget.js)
[^place]: [ui/widgetPlace.js](../../ui/widgetPlace.js)
[^wake]: [lib/wake-watch.js](../../lib/wake-watch.js)
[^poller]: [lib/vendor-poller.js](../../lib/vendor-poller.js)
