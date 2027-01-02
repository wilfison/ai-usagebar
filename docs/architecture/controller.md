---
type: Component
title: Controller
description: The pure owner of the config, the poll, every vendor's result, trend, incident and context scan, built once in enable() so a panel move rebuilds only the view.
tags: [gnome-shell, polling, pure-modules]
generated:
  by: claude/opus-5-6
  at: 2027-01-02T17:06:12Z
sources:
  - id: controller
    title: lib/controller.js
    resource: lib/controller.js
  - id: live-config
    title: lib/live-config.js
    resource: lib/live-config.js
  - id: vendor-store
    title: lib/vendor-store.js
    resource: lib/vendor-store.js
  - id: vendor-selection
    title: lib/vendor-selection.js
    resource: lib/vendor-selection.js
  - id: poll-loop
    title: lib/poll-loop.js
    resource: lib/poll-loop.js
  - id: settings-watch
    title: lib/settings-watch.js
    resource: lib/settings-watch.js
  - id: secret-reader
    title: lib/secret-reader.js
    resource: lib/secret-reader.js
  - id: vendor-detection
    title: lib/vendor-detection.js
    resource: lib/vendor-detection.js
  - id: context-store
    title: lib/context-store.js
    resource: lib/context-store.js
  - id: vendor-source
    title: lib/vendor-source.js
    resource: lib/vendor-source.js
  - id: controller-test
    title: tests/lib/controller.test.js
    resource: tests/lib/controller.test.js
  - id: ext
    title: extension.js
    resource: extension.js
  - id: indicator
    title: ui/indicator.js
    resource: ui/indicator.js
---

# Overview

`lib/controller.js` and the classes it builds hold everything the extension knows between an enable and a disable. The controller itself wires its parts, applies a settings change to them and is all the view talks to.[^controller]

It builds seven classes and passes in what they need:

- `LiveConfig` holds the config as last applied, with the theme and the enabled vendors that derive from it;[^live-config]
- `VendorStore` keeps what is known of each vendor, its status page incident included, and reacts to a fresh result (a notification, a trend sample, a context scan). It reads the live config and the poll set through callbacks, and `applyOptions()` drops the readings of an option turned off;[^vendor-store]
- `VendorSelection` holds the active vendor and the poll set, and writes `active-vendor` for a scroll, a click or a new primary vendor. `sync(config)` resolves both again and answers what moved (with no vendor enabled the active id is null and the poll set empty);[^vendor-selection]
- `PollLoop` says when the poll set is fetched: at the start, on each beat of the poll timer and on a wake-up. Before the start a new interval arms nothing, so no beat comes before the keyring is read;[^poll-loop]
- `SettingsWatch` sorts the settings' `changed` signal: a secret that moved and a new primary vendor are told at once, and the keys of one main-loop turn are handed over once, from an idle;[^settings-watch]
- `SecretReader` reads the keyring, again when a secret changes or could not be settled, and lays its values over the settings ([secrets](/architecture/secrets.md));[^secret-reader]
- `VendorDetection` runs the [auto-enable](/features/auto-enable.md) pass (`detectVendors`, injected) before the first poll, which waits for it, and again after a reset.[^vendor-detection]

`VendorStore` in turn builds:

- `VendorPoller`, with every vendor's last result;
- `VendorSource`, which fetches a vendor and its status page, reads and writes its trend file, holds one `Cache` per directory and lets the dev overrides take their place;[^vendor-source]
- `ContextStore`, which runs the context scans and keeps their last readings;[^context-store]
- `TrendStore`, which keeps each vendor's [usage trend](/features/usage-trend.md).

The last two ask whether their option is on and report a change through a callback.

It is built once in `enable()`, before the first `_place()`.[^ext] A panel item cannot change area in place, so a panel move destroys the `Indicator` and builds a new one. Before, the Indicator owned all of this state and a rebuild threw it away, with exceptions to make up for it (the notifier outside, the cache TTL against a refetch). Now a rebuild replaces only widgets, and the new view paints at once from the controller's state, with no fetch. See [extension lifecycle](/architecture/lifecycle.md).

# Pure, with the shell injected

The module has no `gi://` import. Everything that touches the shell comes in through the constructor:[^controller]

- `settings`: the GSettings object, handed on to `SettingsWatch` (the signal), `VendorSelection` (the vendor keys) and `SecretReader`, through which `readConfig()` reads it;
- `timers` (`seconds`, `millis`, `idle`, `remove`);
- `http`, `getenv` and `signal`, the Cancellable of every request and scan;
- `devFetch`, the dev overrides;
- `makeCache`, `scanSessions`, `scanActivity` and `isCancelled`;
- `notifier`;
- `detectVendors`, the auto-enable pass;
- `_` and `ngettext`.

`extension.js` passes the real ones. The tests pass in-memory settings (`testSettings()`), timers the test fires and a fake fetch.[^controller-test] They check:
- the first poll, the timer and its re-arm;
- that a wake-up fetches only the late vendors and leaves the timer alone;
- that keys changed in one turn are applied once;
- the `primary-vendor` sync;
- that an option turned off clears its state;
- scroll and click selection, and that a scroll fetches only the vendor it stops on;
- context scans only for an adapter with `contextSessions`, and activity reads only for one whose `activityDir` names a directory;
- a second view seeing the results without a fetch, and two views hearing the same reports;
- that `destroy()` leaves no source or handler behind.

# The view contract

The controller talks to every attached view (`attach` / `detach`), in the order they joined. A result that lands with none attached only updates the state. It calls each method only if the view has it, and a view may attach or detach another from inside a report: the one that joined is not called for it, nor is the one that left. A view that throws is not isolated from the next:[^controller]

| Call | When | What the Indicator does |
| --- | --- | --- |
| `onBusy(id, busy)` | a fetch starts or ends | with the popup open, spins the card's refresh button and updates the footer |
| `onVendorChanged(id)` | a result, a trend step or a context scan landed | repaints that segment and that card |
| `onSync({added, activeChanged})` | the poll set or the active vendor moved | rebuilds cards and segments if their signature changed, paints the vendors that joined, expands the active one |
| `onRepaint()` | settings applied, a key that only redraws the desktop widget changed, or `repaint()` (the clock format changed) | repaints every segment and card |
| `onUpdateDue()` | a poll tick, or `update-check-enabled` or `update-install-enabled` changed | runs `UpdateItem.check()` |

The view paints the cards only while the popup is open: a card is not seen in a closed popup and opening it repaints them all, so a callback that lands meanwhile repaints the segments alone.

The view reads back through `config`, `theme`, `activeId`, `shownResult(id)` (the result with the adapter's `display` applied), `latestFetch(ids)` for the footer, `isBusy(id)` (whether a fetch is in flight, for a view that joined midway through it), and `cardView(id, {sessions})`, the `cardModel()` of a card, without the Claude Code sessions when `sessions` is false (see [panel and popup](/architecture/panel-and-popup.md)).[^indicator] Its input goes back the same way:
- the refresh buttons call `refresh(id, {all: true})` and `refreshAll()`;
- a card the person opens, by click or keyboard, calls `ensureLoaded(id)`, which shows "Loading…" and fetches a vendor never fetched (a scroll leaves the "Loading…" state on the ones it only passes), without a notification for it. Any result stays as it is, an error too, so that expanding a card does not insist on a provider that answered 429. The cards `expandOnly()` moves do not call it: a scroll opens one on each step and has its own wait, below;
- `wake()`, called by the extension's `WakeWatch` after a suspend or once the network is back, fetches the vendors `VendorPoller.late()` names (see [extension lifecycle](/architecture/lifecycle.md));
- a scroll calls `cycleActive(delta)`, which reads the settings fresh (the last scroll's write may not be applied yet) and returns the vendor it selected, or null. The card and the segment follow at once, but a vendor that joins the poll set through `active-vendor` alone is fetched once the scroll has rested for 400 ms (`SCROLL_SETTLE_MS`, through the `Debounce` of `lib/debounce.js` that `WakeWatch` uses too), if it is still polled: each vendor passed on the way used to cost a request;
- a click on a segment calls `focusVendor(id)`.

# A setting that changes the reading

`refetchVendors(keys)` (`lib/vendors.js`) names the vendors whose reading a changed key makes wrong: the keys of their `refetchOn`, their secrets and the variables that stand in for those. Each is fetched at once if it is enabled and either polled or already asked for (it shows a reading or an error, or its fetch is in flight): a vendor nobody polls would keep a "no API key" after the key was saved. One still at "Loading…" waits for its card to be opened. One that is off is fetched when it is turned on again, if its card was ever asked for.[^vendor-store] A fetch in flight read the old settings, so it runs again when it lands (`outdated` in `VendorPoller.refresh()`), without a notification for a vendor not polled, and not at all for one turned off meanwhile. Secrets are compared by value first, see [secrets](/architecture/secrets.md).

# What stays module-level

The lock in `withMutex()` (`lib/vendors/fetch-common.js`) still spans controllers. A disable and enable (the screen lock) builds a new controller while the old one's fetch may still be in flight. The Soup session of the [HTTP layer](/architecture/http.md) belongs to the extension and is disposed in `disable()`; only a token refresh already sent goes on, and the same lock makes the new controller's fetch wait for it.
