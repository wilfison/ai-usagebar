---
type: Behavior
title: Panel and popup
description: How results render as panel segments and popup sections, and how single and pinned mode decide what is polled and what a click or scroll does.
tags: [gnome-shell, polling]
generated:
  by: claude/opus-5-5
  at: 2026-12-12T22:39:07Z
sources:
  - id: segments
    title: lib/panel-segments.js
    resource: lib/panel-segments.js
  - id: card-model
    title: lib/card-model.js
    resource: lib/card-model.js
  - id: resolve
    title: lib/config-resolve.js
    resource: lib/config-resolve.js
  - id: controller
    title: lib/controller.js
    resource: lib/controller.js
  - id: readme
    title: README.md
    resource: https://github.com/wilfison/ai-usagebar/blob/main/README.md
---

# Rendering

`ui/indicator.js` is a view: it holds the widgets (`PanelSegments` on the panel, `VendorCards` in the popup) and repaints from the [controller](/architecture/controller.md), which tells it when a vendor changed, when the poll set moved and when everything needs a repaint.[^controller] A [FetchResult](/architecture/fetch-pipeline.md) is rendered two ways:

- **Panel segment**: `PanelSegments.rebuild()` in `ui/panelSegments.js` draws the vendor's logo (or short code, or the [mascot](/features/mascot.md) with `panel-mascot` on); `segmentModel()`[^segments] gives the `{text, tone, severity}` beside it: `panelLabel(barFormat, adapter.placeholders(snapshot))` coloured by `adapter.severity(snapshot)`, with a trailing `⏸` when stale; `⚠` on error; `Loading…` (or `…` beside other segments) while loading.
- **Popup section**: an accordion, one expandable `VendorCard` (`ui/vendorSection.js`) per enabled vendor, kept by `VendorCards` (`ui/vendorCards.js`), with the active vendor's expanded. Its header carries the logo, the name, the plan and a refresh button for that vendor alone; its body is a rounded card repainted on every render from `cardModel()`,[^card-model] which picks the message (no data, loading, an error) or builds `adapter.buildSection(...)` and adds the tooltip-format rows, the usage trend and the provider status incident; the widget only applies it, so that choice is tested without the shell. The rows follow the upstream Linux Mint tray: a window row is its title with the pace alert on the right, the bar, "N% used" against the reset, then the elapsed line. Bars use the severity palette as is; the same colours as text are brightened by `legibleOnDark()` (`lib/theme.js`) when the shell theme is dark, because the palette red is too dark to read as small type there.

The footer under the sections shows the most recent successful fetch among them, with the [mascot](/features/mascot.md) before it, then "Refresh all" and the preferences button. With no vendor enabled, `ui/emptyState.js` takes the place of the sections, with a preferences button of its own. Either preferences button closes the popup as it opens the window. A section's own "Updated" time is the tooltip of its refresh button, and is also printed inside the card after a failed refresh, when that section is older than the footer says.

# Single vs pinned mode

`panelVendors(config)`[^resolve] is the enabled ids of `panel-vendors` in `VENDOR_IDS` order, or the active vendor alone when none is pinned and enabled (**single mode**).

| | Single mode | Pinned mode |
| --- | --- | --- |
| Scroll | Cycles `active-vendor` among enabled vendors (needs at least 2) | Does nothing |
| Click / tap | Opens the popup | Opens the popup, then makes the nearest segment's vendor active |
| `Super+U` / Enter | Opens on the active vendor | Opens on the active vendor (no pointer position) |

The click is resolved after the menu opens, in `open-state-changed` (a no-op in single mode, where the only segment is the active vendor): it reads `Clutter.get_current_event()` and matches its x with `nearestSegment()`, because the shell's own click handling changed in GNOME 50 (a `ClickGesture` replaced `vfunc_event`).

# Polling

The timer polls `pollVendors(config)` = the segments plus the active vendor, in parallel, at the refresh interval (300 s, which is both the default and the schema minimum, because the endpoints rate-limit below that).[^readme] Other enabled vendors render from the results the `VendorPoller` ([fetch pipeline](/architecture/fetch-pipeline.md)) holds, filled lazily on scroll-cycle, their own refresh button or "Refresh all". A fresh result notifies only while its vendor is still polled (or a refresh button asked for it), so a vendor scrolled away mid-fetch stays quiet ([notifications](/features/notifications.md)).

While the popup is open, a 60 s timer repaints every segment and every built section so countdowns tick without hitting the network.
