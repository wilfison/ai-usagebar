---
type: Component
title: Extension lifecycle
description: enable() builds the Controller and the Indicator view and adds the view to the panel; disable() must release every resource it created.
tags: [gnome-shell]
generated:
  by: claude/fable-5-2
  at: 2026-12-08T15:00:00Z
sources:
  - id: ext
    title: extension.js
    resource: extension.js
  - id: indicator
    title: ui/indicator.js
    resource: ui/indicator.js
  - id: controller
    title: lib/controller.js
    resource: lib/controller.js
---

# Overview

`extension.js` is small but owns five things:[^ext]

- the [Controller](/architecture/controller.md) (`lib/controller.js`), built once with the settings and the shell parts it is given (timers, HTTP, cache, context scan, notifier): the config, the poll, every result and the state beside it;
- the `Indicator` (`ui/indicator.js`), the view: built in `_place()` with the controller, the panel box, an `openPreferences` callback, the extension path and `version-name`, then added to the panel at the configured box and index;
- the `Notifier` and the Soup session of the [HTTP layer](/architecture/http.md);
- the `toggle-menu` keybinding (`Super+U`), bound on the extension so it survives rebuilds;
- the `changed::panel-box` / `changed::panel-index` handlers. A panel item cannot change area in place, so a new position destroys and rebuilds the Indicator, once per main-loop turn even when both keys change. Only widgets go: the controller and its results stay, so the new view paints at once and nothing is fetched. `_place()` reads the position from the settings itself, as the controller applies the same change from an idle of its own.

The controller gets a `SecretStore` (`lib/secret-store.js`) and releases it on destroy. `start()`, after the first `_place()`, moves plain-text secrets into the keyring and reads them (see [secrets and the keyring](/architecture/secrets.md)), runs the [auto-enable](/features/auto-enable.md) pass on settings that see them, then the first poll; a vendor auto-enable turns on joins the poll set through the settings change.

`disable()` removes the keybinding, disconnects both signals, drops a pending rebuild, destroys the Indicator, the Controller and the Notifier, in that order, and disposes the Soup session.

# The release invariant

Everything created in `enable()` must be released in `disable()`: widgets, GLib timeout sources (`GLib.Source.remove`), signal handlers, the Soup session of the [HTTP layer](/architecture/http.md), and the Cancellable. Extension reviewers reject extensions that leak on disable.

The discipline is split in two. The Controller's `destroy()` removes the poll timer and the settings idle, disconnects its `changed` handler, cancels its Cancellable (every request and context scan) and releases the dev overrides' timers.[^controller] The Indicator's `_onDestroy()` releases the view: it runs on any destroy, from JS or from the shell tearing the panel down, detaches from the controller, and frees the popup's re-render timer and the menu signal (`connectObject` / `disconnectObject`, `_clearSource()`).[^indicator] Each part it builds under `ui/` owns its own too: `Tooltip` (the hover label shared by the footer and card buttons, with its timer), `PanelSegments` and `UpdateItem` (with the view's own Cancellable). A new part that holds a source or a signal needs its own `destroy()` called from whichever of the two owns it.

# Settings effects

The controller collects keys changed in one main-loop turn (a reset, a prefs page writing two keys) and applies them once from an idle; the pure `settingsEffects(keys)` in `lib/settings-effect.js` asks for each effect at most once: `interval` (re-arm the poll timer, for `refresh-interval`), `updateCheck` (for `update-check-enabled`) or `sync`: re-resolve the poll set, fetch only vendors that newly joined it or whose descriptor lists a changed key in `refetchOn` (see [vendor adapters](/architecture/vendor-adapters.md)), and repaint every section; `rebuildTheme` for `color-*` keys. `primary-vendor` is handled before it: it forces `active-vendor`, whose own change then lands here. Settings themselves are covered in [configuration](/architecture/config.md).
