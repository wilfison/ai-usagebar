---
type: Behavior
title: Desktop widget
description: An optional card on the desktop with the usage of every enabled vendor, behind the windows; what it shows, hides, costs, and where it sits.
tags: [gnome-shell, polling]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T19:20:37Z
sources:
  - id: widget
    title: ui/desktopWidget.js
    resource: ui/desktopWidget.js
  - id: section
    title: ui/widgetSection.js
    resource: ui/widgetSection.js
  - id: scroll
    title: ui/widgetScroll.js
    resource: ui/widgetScroll.js
  - id: place
    title: ui/widgetPlace.js
    resource: ui/widgetPlace.js
  - id: model
    title: lib/widget-model.js
    resource: lib/widget-model.js
  - id: theme-test
    title: tests/lib/theme.test.js
    resource: tests/lib/theme.test.js
  - id: metadata
    title: metadata.json
    resource: metadata.json
  - id: upstream
    title: Upstream PR 703, the GNOME desktop widget
    resource: https://github.com/akitaonrails/ai-usagebar/pull/703
---

# What it shows

Off by default (`desktop-widget`). On, a card sits on the desktop with every enabled vendor, in the order of the popup; there is no list of its own. It is a second view of the [controller](/architecture/controller.md), so it draws the same results as the popup and never asks for one itself.[^widget] The panel indicator is always there too.

- `tabs` layout: one vendor at a time, behind a strip of tabs that scrolls under the wheel. The tab is the widget's own: it never moves `active-vendor`, nor what the popup shows. With a single vendor there are no tabs.
- `list` layout: every vendor stacked.

In both, the first header (and the tabs) stay put and the rest scrolls once the card would outgrow the work area; another tab starts from the top.[^scroll]

The first header holds **Refresh now**, which fetches every enabled vendor and is inert while any of them is being fetched, and the preferences button. Only the buttons, the tabs and the scroll react; the rest of the card swallows the click. Countdowns move once a minute with no request, and only the bodies whose rows changed are drawn again.[^section]

# Show details

`widgetRows()` picks the rows of the popup's card by their kind.[^model] The sessions never get that far: `cardView(id, {sessions: false})` builds the card without them.

| | Without details (default) | With details |
| --- | --- | --- |
| Vendor with usage windows | Its windows, without the trend line | The whole card |
| Vendor without any (OpenRouter, DeepSeek, Moonshot, Grok) | Its rows, as there is nothing else to show | The whole card |
| Plan | Hidden | Beside the name |
| Claude Code sessions | Hidden | Shown, their activity read again once a minute |
| HTTP error | The status alone | The status and the provider's message |
| Failure with a text of free form (`FAILED`) | "Refresh failed: see the popup" | The text |

A vendor that could not be refreshed keeps its last reading, and its "Updated" line then shows, after a `⏸`. This is the only sign of it when the failure leaves no error row, as when offline.

# Privacy

The card is always on screen, so it is in every screenshot and shared screen. Without details it leaves out what can name an account, a project or a session: the plan (OpenRouter's is the key's label), the sessions, the body of an HTTP error and any error text of free form, which may hold a path of the home directory. It does not hide the balance of a vendor that has no usage window, nor the name given to the custom provider.

`metadata.json` declares no `session-modes`, so the shell disables the extension on the lock screen and the card goes with it.[^metadata] Adding `unlock-dialog` one day would put it there: review this first.

# What it costs

While it is on, `pollVendors()` holds every enabled vendor, so each is fetched at every `refresh-interval` and can send [notifications](/features/notifications.md), including the custom endpoint and the vendors [auto-enable](/features/auto-enable.md) turned on. Off, the poll set is what it was.

# Where it sits

A corner (`widget-corner`), two margins and a monitor (`widget-monitor`: 0 is the primary one, a missing one falls back to it), inside the monitor's work area, so it never covers the panel. It cannot be dragged.[^place]

The card is inside a container in `global.window_group`: above the wallpaper and any window of type `DESKTOP`, which is how icon extensions such as DING draw, and below every other window. Icons under the card get no click. It is not shown in the overview.

# Theme

`ShellScheme` picks the dark or the light variant, as for the popup, and [Blur my Shell](/architecture/panel-and-popup.md) blurs the card as it does a menu. Without it, the card's opacity has to keep the text legible over any wallpaper. Contrast over the two extremes, checked by a test that reads the stylesheet:[^theme-test]

| Variant, wallpaper | Text | Dimmed text | Weakest severity colour |
| --- | --- | --- | --- |
| Dark, black | 14.8 | 7.7 | 7.5 |
| Dark, white | 9.4 | 5.4 | 4.6 |
| Light, black | 12.6 | 5.4 | 4.4 |
| Light, white | 14.5 | 5.7 | 5.2 |

The bounds are 4.5 for text and 3 for the severity colours, which `legibleOnLight()` darkens on the light card. Each variant has its own colour for dimmed text and for the pace marker; the popup has [other targets](/architecture/panel-and-popup.md). Blurred, the contrast depends on the wallpaper and on Blur my Shell's settings.

# Differences from upstream

A port of the behaviour of upstream's widget, not of its code, which draws the output of the Rust binary.[^upstream] Here it shows every enabled vendor instead of a list of its own, hides the plan and the error body without details, has a light variant, goes in a container because of Blur my Shell and restacks when a window is mapped. Its cached-reading label (#719) is the `⏸` of the panel here, also put before the "Updated" line.

# Not checked live

GNOME Shell 47 to 50, X11 sessions, fractional scaling and the lock screen: only shell 51 on Wayland was run, in the [headless shell](/development/headless.md), with two monitors, DING and Blur my Shell.

[^widget]: [ui/desktopWidget.js](../../ui/desktopWidget.js)
[^section]: [ui/widgetSection.js](../../ui/widgetSection.js)
[^scroll]: [ui/widgetScroll.js](../../ui/widgetScroll.js)
[^place]: [ui/widgetPlace.js](../../ui/widgetPlace.js)
[^model]: [lib/widget-model.js](../../lib/widget-model.js)
[^theme-test]: [tests/lib/theme.test.js](../../tests/lib/theme.test.js)
[^metadata]: [metadata.json](../../metadata.json)
[^upstream]: [Upstream PR 703, the GNOME desktop widget](https://github.com/akitaonrails/ai-usagebar/pull/703)
