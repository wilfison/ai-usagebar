---
type: Playbook
title: Headless shell
description: tools/headless.sh runs an isolated headless gnome-shell with its own HOME, dconf, cache and D-Bus to check the extension live.
tags: [testing, gnome-shell]
generated:
  by: claude/opus-5-6
  at: 2026-12-25T18:38:00Z
sources:
  - id: headless
    title: tools/headless.sh
    resource: tools/headless.sh
  - id: fake
    title: lib/debug.js
    resource: lib/debug.js
  - id: devfetch
    title: ui/devFetch.js
    resource: ui/devFetch.js
  - id: vendor-fakes
    title: lib/vendors (each parser's fakeSnapshot)
    resource: lib/vendors
---

# Overview

A gnome-shell with its own HOME, dconf, cache and D-Bus session, a virtual 1920x1080 monitor, and this checkout linked in; nothing touches the real session.[^headless] State lives in `$AI_USAGEBAR_HEADLESS_DIR` (default `/tmp/ai-usagebar-headless`). Run the script with no arguments for every subcommand.

```bash
tools/headless.sh start --fake-pct 40 --fake-pct-weekly 95   # --lang pt_BR, --fake-error zai,openai:stale, --fake-delay 3000, --fake-incident partial_outage
                                           # --fake-elapsed 62, --fake-trend, --dark, --widget (the desktop widget on), --monitor 1280x720 (one more, right of the last),
                                           # --extension blur-my-shell@aunetx (repeatable; one more extension),
                                           # --refresh-interval 86400,
                                           # --fake-update 99.0.0[:fail] (a fake release and install),
                                           # --env DEEPSEEK_API_KEY=sk-test (repeatable)
                                           # --first-run: a new install, with no vendor turned on
                                           # --keyring: an unlocked gnome-keyring login collection
                                           #   (without it the session has no keyring);
                                           #   then `keyring status|get KEY|set KEY VALUE|clear KEY|lock`
tools/headless.sh set panel-vendors "['anthropic','openai']"   # get KEY; gsettings ARGS... for anything else
tools/headless.sh popup open               # popup close; no coordinates needed
tools/headless.sh refresh anthropic        # fetch now (all polled vendors without an ID), so notifications can fire
tools/headless.sh notifications            # delivered notifications, "title | body", then " | [Update, What's new]" with buttons
tools/headless.sh notification-action 'Update available' Update   # press a button; the title is a prefix
tools/headless.sh update-check             # turn the update check on (start turns it off) and run it now
tools/headless.sh reload                   # disable + enable the extension, dconf kept (stop + start wipes it)
tools/headless.sh probe                    # active vendor, poll set, segments, results, views attached, the desktop widget (JSON)
tools/headless.sh click 900 16; tools/headless.sh keys Super_L u
tools/headless.sh shot popup 800 0 500 640 # tmp/screenshots/popup.png, delete when done
tools/headless.sh shot-popup popup         # the open popup, cropped to its border
tools/headless.sh shot-widget widget       # the desktop widget's card (`set desktop-widget true` or `start --widget`)
tools/headless.sh prefs --page popup; tools/headless.sh shot-window prefs   # preferences on a page, frame only
tools/headless.sh log 'JS ERROR|ai-usagebar'; tools/headless.sh stop
```

# Gotchas

- `start` writes `true` to the switches of Anthropic, OpenAI, Z.AI and OpenRouter, so there are cards to look at: no vendor is on by default, and the isolated HOME has no credential. `--first-run` leaves them out, to check the empty popup and [auto-enable](/features/auto-enable.md); an empty `{}` at `$AI_USAGEBAR_HEADLESS_DIR/home/.claude/.credentials.json` and a `reload` stand for a login.[^headless]
- JS changes need `stop` + `start`: the shell loads them once. `reload` reruns `enable()` (auto-enable, the first poll) on the same JS and settings. It returns once the extension is enabled again, and fails when disabling or enabling takes over 10 s. By hand, do not call `disableExtension()` and `enableExtension()` in one `eval`: both only write settings the shell reads later, so nothing is rebuilt.[^headless]
- In zsh a `$VAR` holding several words is not split: write `set KEY VALUE` per call instead of a shared prefix variable.
- `--extension UUID` enables another installed extension beside this one. One from the user's directory is copied into the isolated HOME, never linked, so the session cannot write into the real install; one from `/usr/share` is used as is. For `ding@rastersoft.com` a `Desktop` folder with a file is made, or it opens no window.
- `prefs` and `shot-window` skip windows of type `DESKTOP`, such as the one an icon extension covers the screen with. The session starts dark without `--dark` (the shell's own default), so ask for light with `gsettings set org.gnome.desktop.interface color-scheme prefer-light`.
- `probe` finds the widget through the extension object, not the indicator: `widget` is null while it is off, else the geometry of its container and card, the container's children, what `window_group` holds from bottom to top, the theme variant, the tab picked, each tab's and button's rectangle, and per provider drawn its plan and the kinds and texts of its rows; also the monitor's work area and, in the list layout, the scroll area's rectangle, value, page and upper limit.
- `prefs` closes the popup first, so `shot-window` is not covered.
- `--lang LL` works without `LL.UTF-8` installed: the first other UTF-8 locale of `locale -a` becomes `LANG` and `LANGUAGE` is `LL:<that locale>`. The second entry is needed because GLib translates an extension's strings only when gnome-shell's own catalog has the active language, and a language without its language pack has none. Dates and numbers then follow the carrier locale, so only the strings are checked.[^headless]
- Read button and segment geometry from `probe` before clicking; a click outside the button hits the clock.
- `start` spends the first events of the virtual pointer, which a fresh device drops.
- `prefs` reopens preferences in a fresh process, because the prefs service keeps the `.mo` it first loaded ([i18n](/development/i18n.md)). `--page` reaches that process through the bus's activation environment (`AI_USAGEBAR_PREFS_PAGE`), since the service is D-Bus activated.
- `start` leaves the overview the session opens in, so shots show the desktop. Fake data is fetched again every `refresh-interval`, which undoes an `eval` edit of a result; `--refresh-interval 86400` holds it.
- The cursor shows in shots: `move` it off the target first.
- No settings portal runs, so the accent colour stays the default whatever `accent-color` says.
- [Screenshots](/development/screenshots.md) chains these into the README images.

# Fake data overrides

Also honoured by `make run`:[^fake]

| Variable | Effect |
| --- | --- |
| `AI_USAGEBAR_FAKE_PCT` | Every adapter returns `fakeSnapshot(pcts, now, config)`, custom provider included |
| `AI_USAGEBAR_FAKE_PCT_<KIND>` | One window kind, for every vendor that has it: `SESSION`, `WEEKLY`, `MONTHLY`, `SONNET`, `SCOPED`, `MCP`, `CODE_REVIEW`, `CREDITS`, `SPEND` (OpenAI's individual spending limit). Any of them turns synthetic usage on; an unset kind takes `AI_USAGEBAR_FAKE_PCT`, or 0 without it. `tools/headless.sh start --fake-pct-<kind> N` (`--fake-pct-code-review`) and `make headless FAKE_PCT_<KIND>=N` pass them |
| `AI_USAGEBAR_FAKE_ELAPSED` | How much of every fake window has passed (0..100, default 0), so pace, the "on pace for" projection and the pace marker have something to show. Alone it fakes nothing |
| `AI_USAGEBAR_FAKE_TREND` | `1`: each fake window's [usage trend](/features/usage-trend.md) starts from a seeded rising line ending at its percentage, instead of waiting for three fetches |
| `AI_USAGEBAR_PREFS_PAGE` | A nav id (`popup`, `anthropic`...): the preferences open on that page |
| `AI_USAGEBAR_FAKE_ERROR` | `zai,openai:stale` (`*` for all): with FAKE_PCT, `id` is an error and `id:stale` a stale snapshot with an HTTP 503 `lastError`; without it, the real fetch runs against an HTTP 503 (and writes that cache) |
| `AI_USAGEBAR_FAKE_DELAY_MS` | Every fetch waits first, to see loading states |
| `AI_USAGEBAR_FAKE_UPDATE` | `99.0.0`, `99.0.0:ok` or `99.0.0:fail`: the [update check](/features/update-check.md) answers that version as the latest release with no request and writes no `<cacheRoot>/update_check`; the `Updater` counts as installable (also as a linked checkout) and its install downloads and runs nothing: it waits `AI_USAGEBAR_FAKE_DELAY_MS` (5 s when unset, cancelled by `disable()`), then succeeds and reads that version as the one on disk, or with `:fail` fails as `subprocess`. `tools/headless.sh start --fake-update V` passes it |
| `AI_USAGEBAR_FAKE_INCIDENT` | A Statuspage severity (`partial_outage`, `major_outage`, `degraded_performance`, `under_maintenance`): every [provider status](/features/provider-status.md) lookup answers with a fake incident, no request made |

Kimi's 5h window and the custom provider's paced metric read `SESSION`. `CREDITS` is the consumed share of a balance or pool: OpenRouter, DeepSeek, Ollama credits, Anthropic cloud credits and the custom provider's money metric. This lets one session test mixes such as a capped weekly with a quiet session, or a drained balance next to idle windows.[^vendor-fakes]

The parsing is pure (`lib/debug.js`, the windows in `lib/vendors/fake.js`, the seeded line in `seedTrend()` of `lib/trend.js`); `DevFetch` in `ui/devFetch.js` reads the variables once per enable and wraps every vendor fetch with them; the extension hands the same object to the `Updater` and the update item, so nothing else reads the environment.[^devfetch]
