---
type: Playbook
title: Upstream sync
description: make upstream-diff lists the Rust upstream changes since a tag that touch code this port mirrors.
tags: [gnome-shell]
generated:
  by: claude/opus-5-6
  at: 2026-12-25T18:38:00Z
sources:
  - id: tool
    title: tools/upstream-diff.sh
    resource: tools/upstream-diff.sh
---

# Overview

`make upstream-diff FROM=<last synced tag>` clones or fast-forwards [akitaonrails/ai-usagebar](https://github.com/akitaonrails/ai-usagebar) into `tmp/ai-usagebar-rust` and prints the CHANGELOG entries since that tag, then the commits and files touching code this port mirrors (our vendors, shared pacing/format/notify logic, its `gnome-extension/`), and only counts the rest (macOS, Windows, most of the TUI, vendors we lack).[^tool] Triage starts from that list. The last synced tag is v1.64.0. The script follows the upstream paths in its `PORTED` list: one per vendor directory in `lib/vendors/` (derived, with a warning when upstream has no directory of that name), plus the shared modules ported from upstream, kept by hand (`src/report.rs` among them, for the trend samples, `src/vendor.rs` for the brand colours, `src/usage.rs` for the snapshot types and the rules derived from them, `src/tui/panels.rs`, the one TUI file followed, for the rule of when a row shows its pace, and `windows/popover/src/model.js`, the one tray popover file followed, for the pace thresholds and warm-up that `lib/pacing.js` mirrors); a path missing there is only counted.

# Steps

Get the list of changes this way, never from memory or from the GitHub release notes alone.

1. Read the last synced tag above.
2. Run `make upstream-diff FROM=<that tag>`. Add a shared module missing from `PORTED` first.
3. Triage every CHANGELOG entry into worth porting, already covered here, or not applicable (macOS, Windows, TUI, tray, KDE, XFCE, packaging and vendors this port lacks). The GNOME desktop widget (#703, #733, #719) is ported as [behaviour, not as code](/features/desktop-widget.md): its geometry lives in `lib/widget-model.js`, so read upstream changes to `gnome-extension/widget-model.js` and `desktop-widget.js` too. For each candidate read the upstream diff in the clone (`git -C tmp/ai-usagebar-rust show <sha>`) and the local code it maps to before classifying it.
4. Report that triage and stop. Implement only what the user then picks. The `upstream-triage` agent does steps 1 to 4.
5. After porting, or when nothing applies: set the new last synced tag above, add the `docs/log.md` entry ("Upstream sync to vX.Y.Z", with what was ported and what was left out and why), cite `(upstream vX.Y.Z)` in the `CHANGELOG.md` entry of a ported change, and check that the [provider status](/features/provider-status.md) component names still exist on the live status pages.

# GNOME Shell sources

The installed shell's JS is in a gresource: `gresource extract /usr/lib/gnome-shell/libshell-*.so /org/gnome/shell/ui/panelMenu.js`. Other versions come from GitLab, e.g. `curl -sS https://gitlab.gnome.org/GNOME/gnome-shell/-/raw/49.0/js/ui/panelMenu.js`. Behaviour that changed between 47 and 51 (the panel click, see [panel and popup](/architecture/panel-and-popup.md)) is checked live only on the installed version; cite the source for the others.
