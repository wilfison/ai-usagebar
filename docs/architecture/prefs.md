---
type: Component
title: Preferences window
description: prefs.js runs in its own process with pure imports only and replaces the stock tabs with a sidebar split view.
tags: [gnome-shell]
generated:
  by: claude/opus-5-6
  at: 2027-01-02T16:57:17Z
sources:
  - id: prefs
    title: prefs.js
    resource: prefs.js
  - id: nav
    title: lib/prefs-nav.js
    resource: lib/prefs-nav.js
  - id: pages
    title: lib/prefs-pages.js
    resource: lib/prefs-pages.js
---

# Process boundary

`prefs.js` runs in a separate process and cannot import the gi-bound adapter registry.[^prefs] The Display page (`prefs/display.js`) uses `lib/vendors.js` (`VENDOR_LABELS`) for the primary-vendor combo, and the prefs code imports only pure modules otherwise (`prefs/custom.js` takes `validateMapping` and `parseExtraHeaders` from `lib/vendors/custom/mapping.js` for its JSON editors, which keeps the response parser out of the prefs process).

# Pages

Pages live in `prefs/`, one per file (`panel.js`, `popup.js`, `widget.js`, `display.js`, `behavior.js`, `about.js`, `custom.js`), built from one kind of row per file: the plain GSettings rows in `prefs/widgets.js`, `secret-rows.js`, `json-editor.js`, `color-row.js` and `shortcut-row.js`. Built-in vendor pages are data: each vendor's descriptor (`lib/vendors/<id>/meta.js`) carries its groups as `prefs(_)`, built from the row helpers in `lib/prefs-rows.js`, and `vendorPageSpec` in `lib/prefs-pages.js`[^pages] hands them to `specPage()` (`prefs/spec-page.js`); the custom provider has none and keeps its hand-built page; an entry with a `validate(text, _)` becomes an apply-button row saved only when that finds no problem. `addValidatedEntry()` (`prefs/widgets.js`) adds it with a second row under it that says the problems in text while there are any, never as markup, and sets them as the accessible description of the field, which it also marks invalid; the JSON editors show theirs through the same `problemLabel()`. The custom page uses the same function for its URL, auth header and auth scheme, whose every saved value sets off a fetch with the key, and takes its key and environment variable from `secretRows()`, added by the exported `addSpecRow()`: on every page the key comes first and the variable's name below it, checked by `envNameProblems()` ([secrets](/architecture/secrets.md)). Secret fields (password rows, the custom extra headers editor) are not bound to GSettings: they go through one `SecretFields` per window (`prefs/secret-fields.js`), which keeps them in the keyring (see [secrets and the keyring](/architecture/secrets.md)). An Adwaita row reads its title as markup by default, so one that shows the user's text, the custom provider's name on the Panel page, is built with `use_markup: false`. The dialog of "Reset all settings" says that the API keys are deleted too, or, when the keyring is locked or unavailable and holds copies (`SecretFields.keepsCopies()`), that these stay and only the plain text ones are deleted; "Reset" can be pressed once that is known. `make pack` ships `prefs/` through `--extra-source`, so a new top-level directory needs one too. A row that only matters under another switch is bound insensitive to it with `Gio.SettingsBindFlags.GET`: on the Behavior page, "Warn about unused weekly quota" follows `notify-enabled`, and "Install updates from the notification" (`update-install-enabled`) follows `update-check-enabled`; on the Desktop widget page every other row follows `desktop-widget`.

# Sidebar

`prefsNav(_)` in `lib/prefs-nav.js`[^nav] lists General (Panel, Popup, Desktop widget, Display, Behavior, About) and Vendors (one item per `VENDOR_IDS`). `fillPreferencesWindow` builds one `Adw.PreferencesPage` per item (a builder, else its spec) and throws on an id with neither. They go into a `Gtk.Stack` beside a `navigation-sidebar` list inside an `Adw.NavigationSplitView`, which collapses below 560sp.

The content side is one `Adw.ToolbarView` around the whole stack, so the `Adw.Banner` under its header bar, shown when the keyring is missing, locked or refuses a write, covers every page ([secrets and the keyring](/architecture/secrets.md)).

The shell's `Adw.PreferencesWindow` has no sidebar, so the split view replaces its content with `window.set_content()`, called **last**, after `window.add()` of an empty page: the shell rejects a window whose `visible_page` is null.
