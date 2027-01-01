---
type: Behavior
title: Panel and popup
description: How results render as panel segments and popup sections, and how single and pinned mode decide what is polled and what a click or scroll does.
tags: [gnome-shell, polling]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T20:27:51Z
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
  - id: card-body
    title: ui/cardBody.js
    resource: ui/cardBody.js
  - id: scheme
    title: ui/shellScheme.js
    resource: ui/shellScheme.js
  - id: stylesheet
    title: stylesheet.css
    resource: stylesheet.css
  - id: bms
    title: Blur my Shell, integrating with other extensions
    resource: https://github.com/aunetx/blur-my-shell/blob/master/docs/extension-integration.md
  - id: readme
    title: README.md
    resource: https://github.com/wilfison/ai-usagebar/blob/main/README.md
---

# Rendering

`ui/indicator.js` is a view: it holds the widgets (`PanelSegments` on the panel, `VendorCards` in the popup) and repaints from the [controller](/architecture/controller.md), which tells it when a vendor changed, when the poll set moved and when everything needs a repaint.[^controller] A [FetchResult](/architecture/fetch-pipeline.md) is rendered two ways:

- **Panel segment**: `PanelSegments.rebuild()` in `ui/panelSegments.js` draws the vendor's logo, tinted with its `brandColor` when the descriptor has one (`vendorBrandColor()` in `lib/vendors.js`: Claude, DeepSeek and Mistral; a mark that is black or white by design keeps the text colour), or its short code, or the [mascot](/features/mascot.md) with `panel-mascot` on; `segmentModel()`[^segments] gives the `{text, tone, severity}` beside it: `panelLabel(barFormat, adapter.placeholders(snapshot))` coloured by `adapter.severity(snapshot)` (the window nearest to its limit, which need not be the one the format shows: a design choice described in [label placeholders](/features/label-placeholders.md)), with a trailing ` !` when critical and `⏸` when stale; with the popup open the text has no colour of its own and takes the button's, which the shell matches to its highlight (the critical red on it measured 1.9:1); `⚠` on error; `Loading…` (or `…` beside other segments) while loading.
- **Popup section**: an accordion, one expandable `VendorCard` (`ui/vendorSection.js`) per enabled vendor, kept by `VendorCards` (`ui/vendorCards.js`), with the active vendor's expanded. Its header carries the logo (in the brand colour too, except during a provider status incident, whose colour takes the logo and the name), the name, the plan, while collapsed the usage at a glance, a button that opens the vendor's usage page (`vendorDashboardUrl()`, none for the custom provider), and a refresh button for that vendor alone; its body is a rounded card, redrawn on a render only when its rows changed (so a button among them keeps its focus), from `cardModel()`,[^card-model] which picks the message (no data, loading, an error) or builds `adapter.buildSection(...)` and adds the tooltip-format rows, the usage trend and the provider status incident; the widget only applies it, so that choice is tested without the shell. The rows follow the upstream Linux Mint tray: a window row is its title with the pace alert on the right, the bar, "N% used" against the reset, then the elapsed line. Bars use the severity palette as is; as text its colours go through `textColorOn()`, see [contrast](#contrast).

What a card shares with the desktop widget sits outside the popup's own classes: `ui/cardBody.js` fills a body from the rows (blocks of loose lines), marks a header under an incident and drops a plan that repeats the name; `ui/vendorMark.js` answers a vendor's logo and brand colour; `ui/shellScheme.js` tells a dark shell theme from a light one by the foreground of the quick settings menu (the clock's as a fallback), and hears the theme change.[^card-body][^scheme]

The footer under the sections shows the most recent successful fetch among them, with the [mascot](/features/mascot.md) before it, then "Refresh all" and the preferences button. With no vendor enabled, `ui/emptyState.js` takes the place of the sections, with a preferences button of its own. Either preferences button closes the popup as it opens the window. Below the footer, `UpdateItem` (`ui/updateItem.js`) adds two items while a newer release is known: the first installs it (*Update to X*), turns into an insensitive *Updating…* while the `Updater` works, then into the insensitive reminder *Updated to X: log out to finish*; *What's new* opens the release page. When installing is not allowed it is the single *Update available: X* link of before. It rereads the version on disk on every check, when the popup opens and when an install it started ends, so the reminder survives a panel move or a screen lock; nothing is subscribed to ([update check](/features/update-check.md)). A section's own "Updated" time is the tooltip of its refresh button, or the notice below when there is one.

# Collapsed cards

`headerSummary()`[^card-model] gives a collapsed card its usage at a glance, on the right of the header and in the severity colour: `62% · 1h 10m`, the window of `adapter.peakUsage()` and its countdown, with `⏸` for an [old reading](#old-readings), `⚠` after an error and `…` during a first fetch. Of two windows as full as each other it is the last to reset. The number follows the severity of the panel label, so a limit kept out of that ([OpenAI's named ones](/vendors/openai.md)) is kept out of it too. A vendor with only a balance, or that reported no window, shows no number, and one never fetched shows nothing: the summary asks for no request of its own (opening the card does, see [polling](#polling)). The expanded card hides it, as its first rows say the same. When the header is too narrow the plan is cut, never the summary.

# What a row can be used for

The row builders are shared with the desktop widget, so a row only carries data: `copyText`, a command to copy, or `url`, a page to open. The popup passes `withAction(line, model)`, which adds the button or makes the row one; without it the row is drawn as plain text. Every page is opened by `openUrl()` (`ui/openUrl.js`), the releases page too. It takes https alone, and every address is written in the code. The indicator keeps it in a field, read on each click, so that a live check can put a spy there, and closes the popup afterwards.

# A fetch in flight

While a vendor is being fetched its refresh button is inert and shows the shell's `Spinner` in the place of the icon (`setButtonSpinning()` in `ui/tooltip.js`), the footer says "Refreshing…" instead of the time and "Refresh all" is inert too, until the last one ends. A playing spinner redraws on every frame, so it exists only in the open popup: `VendorCards.syncBusy()` reads `isBusy(id)` on each `onBusy()`, after each render (which covers a popup opened or a card rebuilt midway) and when the popup closes, which puts the icons back. The desktop widget's button is only dimmed.

# Keyboard and screen readers

The arrows and `Tab` stop at the header of each card, at the buttons among the rows of the open one (copy, the incident) and at the two footer buttons. The shell gives the focus to a header as a whole, so the buttons in it cannot have it: `F5` on a focused header runs the refresh of its vendor, with no effect while one is in flight, and the tooltip of that button names the key. The usage page has no key, only the mouse and touch.

Each refresh button is named after its vendor ("Refresh Anthropic"). The panel button is named after what it shows, `AI Usage Bar: Anthropic 40% · 2h 29m, OpenAI Error`: `PanelSegments` sets it on every paint from the `spoken` of each segment, through `panelName()`,[^segments] which has words in the place of `⚠`, `…`, `!` and `⏸`. A bar (`ui/bar.js`) has the role `LEVEL_BAR` and its title and share as its name, "Session: 40% used".

# Taller than the screen

The shell limits the popup to the height of the work area and lets the open card scroll, but decides so only as the card opens, which is now often before its rows are there. `VendorCards.render()` decides again for the open card after each render, by the same rule.

# Old readings

`cardModel()` calls a reading `aged` when its last refresh failed (`stale`) or when it is older than twice the refresh interval, as the one of a vendor nobody polls: one late or missed poll does not count, two do. The card then opens with `notice`, "Showing data from 14:02" (with the date on another day) in the warning colour. `popupRows()`[^card-model] sets the order: the incident, the notice, the reason of the failure (`http-error`, which the adapters put last), then the rest, without the footer. The notice is kept out of `model.rows`, so the [desktop widget](/features/desktop-widget.md), which picks from those with `widgetRows()` and `drawnRows()`, keeps its own sign: the footer after a `⏸`, for `stale` alone.

# Contrast

The card, the footer and the empty state sit in insensitive menu items, whose text colour is too faint to read, so `stylesheet.css` gives them their own, by scheme: `ShellScheme.applyTo()` puts `aiusagebar-scheme-dark` or `aiusagebar-scheme-light` on the popup's box, and the indicator applies it again and repaints when the theme changes.[^scheme] Secondary text (`aiusagebar-dim`) is a colour with alpha, never `opacity`, which St ignores in CSS. The pace marker has a colour for each scheme too.[^stylesheet]

The targets are 4.5:1 for text and 3:1 for the marker on its track, against the card of the default GNOME 51 themes, `POPUP_CARD` in `lib/theme.js`: `#3f3f42` dark and `#ececec` light, measured on a screenshot. A severity colour as text is mixed towards white by `legibleOnDark()` or towards black by `legibleOnLight()` until it meets that; a test proves it for the default palette. The desktop widget uses the same colours, over a wallpaper, with [bounds of its own](/features/desktop-widget.md).

| On the card | Dark | Light |
| --- | --- | --- |
| Text | 9.2 | 13.3 |
| Secondary text | 5.5 | 6.6 |
| Weakest severity colour | 4.5 | 4.8 |
| Pace marker on the track | 6.5 | 8.2 |

Measured in the headless shell: the colour of the theme node laid over a flat pixel of the card. Third-party shell themes and a blurred popup are not covered: over a light blur of a saturated wallpaper the severity colours fall to about 2:1.

# Blur my Shell

[Blur my Shell](https://github.com/aunetx/blur-my-shell) blurs the popup on its own, as any shell menu, so the popup does not opt in. `stylesheet.css` only undoes two side effects:[^stylesheet]

- It fills the box inside every `.popup-sub-menu`, which would draw a second frame around the card. That box is kept transparent.
- The card and the footer sit in non-reactive menu items, so they take the shell's inactive text colour, too faint over a blurred background. They get another one, secondary text included, while the popup is blurred (`bms-popup-blurred`), light or dark after the style class Blur my Shell sets on the `uiGroup`. The one case left out is its transparent background with the shell theme preserved, where the class does not tell light from dark.

The desktop widget is not a menu, so it does opt in: its card carries `bms-popup-blur-target`, which does nothing without the extension. Blur my Shell then draws the blur in an actor of its own beside the card, as a child of the same parent, and makes the card's background transparent. That is why the card sits in a plain container instead of straight in `window_group`, where that actor ended up inside the card and broke its layout. Its text colour follows the same `uiGroup` classes. With "Override background" off there, the card keeps its own background, over the blur. `ShellScheme` also listens to the `uiGroup` classes, since Blur my Shell recolours the menus through them.[^scheme]

In the popup its integration classes[^bms] are not used: `bms-popup-blur-target` on the cards would leave the rest of the popup without a background, `bms-popup-blur-skip` would turn the blur off, and `bms-redraw-blur-instant` made no difference when measured with version 78. While a card expands or collapses, the blur is one frame behind the popup; that is on its side.

# Single vs pinned mode

`panelVendors(config)`[^resolve] is the enabled ids of `panel-vendors` in `VENDOR_IDS` order, or the active vendor alone when none is pinned and enabled (**single mode**). With no vendor enabled there is no active vendor (`normalizeActive()` answers null), no segment and an empty poll set: the button shows the mascot alone, the popup the empty state, and nothing is read or fetched.

| | Single mode | Pinned mode |
| --- | --- | --- |
| Scroll | Cycles `active-vendor` among enabled vendors (needs at least 2) | Does nothing |
| Click / tap | Opens the popup | Opens the popup, then makes the nearest segment's vendor active |
| `Super+U` / Enter | Opens on the active vendor | Opens on the active vendor (no pointer position) |

The click is resolved after the menu opens, in `open-state-changed` (a no-op in single mode, where the only segment is the active vendor): it reads `Clutter.get_current_event()` and matches its x with `nearestSegment()`, because the shell's own click handling changed in GNOME 50 (a `ClickGesture` replaced `vfunc_event`).

# Polling

The timer polls `pollVendors(config)` = the segments plus the active vendor, in parallel, at the refresh interval (300 s, which is both the default and the schema minimum, because the endpoints rate-limit below that).[^readme] With the desktop widget on (`desktop-widget`), `pollVendors()` adds every other enabled vendor, including the ones [auto-enable](/features/auto-enable.md) turned on by itself, since the widget shows them all. Otherwise the other enabled vendors render from the results the `VendorPoller` ([fetch pipeline](/architecture/fetch-pipeline.md)) holds, filled lazily on scroll-cycle, when the person opens their card, by their own refresh button or "Refresh all". A fresh result notifies only while its vendor is still polled (or a refresh button asked for it), so a vendor scrolled away mid-fetch stays quiet ([notifications](/features/notifications.md)).

A 60 s timer, for as long as the indicator lives, repaints every segment, and the cards too while the popup is open, so countdowns and pace move between polls (up to a day apart) without hitting the network. It used to run only with the popup open, which left the panel's countdown frozen until the next poll.

[^card-body]: [ui/cardBody.js](../../ui/cardBody.js)
[^scheme]: [ui/shellScheme.js](../../ui/shellScheme.js)
[^stylesheet]: [stylesheet.css](../../stylesheet.css)
[^bms]: [Blur my Shell, integrating with other extensions](https://github.com/aunetx/blur-my-shell/blob/master/docs/extension-integration.md)
