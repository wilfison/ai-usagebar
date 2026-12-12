---
type: Behavior
title: Mascot
description: The robot in icons/ whose mood follows the usage, where it shows and why a failure never has a mood.
tags: [pure-modules, gnome-shell]
generated:
  by: claude/opus-5-5
  at: 2026-12-12T22:39:07Z
sources:
  - id: mood
    title: lib/mood.js
    resource: lib/mood.js
  - id: shown
    title: lib/shown-mood.js
    resource: lib/shown-mood.js
  - id: segments
    title: ui/panelSegments.js
    resource: ui/panelSegments.js
  - id: empty
    title: ui/emptyState.js
    resource: ui/emptyState.js
  - id: about
    title: prefs/about.js
    resource: prefs/about.js
  - id: build
    title: tools/screenshots/build.py
    resource: tools/screenshots/build.py
---

# Moods

Five moods, each a `icons/mascot-<mood>.svg` in colour and a `-symbolic` one: `happy`, `suspicious`, `angry` and `sparking` are the four bands of `severityFor()`, and `broken` is only for 100%.[^mood]

- `moodFor(pct)` reads a percentage; notifications use it.
- `resultMood(res, adapter)` reads a vendor's result: `broken` with its peak window at 100%, else the adapter's `severity`, so a balance vendor has a mood without a percentage.
- `shownMood(controller, ids)` is the mood nearest to the limit among vendors.[^shown] It is apart from `lib/mood.js` because the preferences process imports that one and must not load the adapter registry.

A failure, a load or no result gives `null`, never a mood: `broken` means a used up quota and nothing else.

# Where it shows

| Place | Version | Mood |
| --- | --- | --- |
| Popup footer, beside "Updated" | Colour | Nearest to the limit among the enabled vendors with a reading; hidden with none |
| Popup with no vendor enabled, with a button to the preferences[^empty] | Colour | Happy |
| Panel, with `panel-mascot` on (off by default) | Symbolic | Each segment's own vendor; the logo or short code stays while it has no reading[^segments] |
| [Notifications](/features/notifications.md) | Colour, and symbolic for their source | The usage reported, else happy |
| About page of the [preferences](/architecture/prefs.md)[^about] | Colour | Happy |
| README and its [card](/development/screenshots.md) | Colour | On the card, the percentage of the panel label; `build.py` repeats the bands[^build] |

It is left out of the cards, where the bars already say it per vendor, and it is not the custom provider's icon, which must not look like a service of this project.

[^mood]: [lib/mood.js](../../lib/mood.js)
[^shown]: [lib/shown-mood.js](../../lib/shown-mood.js)
[^segments]: [ui/panelSegments.js](../../ui/panelSegments.js)
[^empty]: [ui/emptyState.js](../../ui/emptyState.js)
[^about]: [prefs/about.js](../../prefs/about.js)
[^build]: [tools/screenshots/build.py](../../tools/screenshots/build.py)
