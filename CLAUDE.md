# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A GNOME Shell extension (GJS, ES modules, `shell-version` 47 to 51, developed on 50) that shows AI plan
usage in the top panel for Anthropic, OpenAI, Z.AI, OpenRouter, DeepSeek, Kimi, Ollama Cloud, Moonshot,
MiniMax, Mistral and one user-mapped custom provider. Port of the Rust Waybar widget
[ai-usagebar](https://github.com/akitaonrails/ai-usagebar). There is no build step: gnome-shell loads
the JS as-is. This checkout is NOT the installed extension: `~/.local/share/gnome-shell/extensions/ai-usagebar@wilfison`
is a separate copy, so editing here does not change the running shell. `tools/headless.sh` symlinks
this checkout into its isolated HOME, so check changes there.

## Commands

The `Makefile` is the dev loop (`make` lists targets):

```bash
make test        # all tests (NO_COLOR=1 for plain output)
gjs -m tests/lib/vendors/anthropic/parser.test.js   # one test file
make lint        # tools/lint.sh
make eslint      # needs `npm ci`
make validate    # metadata.json + gschema --strict
make i18n-check  # stale .pot / malformed .po
make docs-check  # docs/ frontmatter, footnotes, links, indexes, log order
make headless    # isolated headless gnome-shell (tools/headless.sh)
make screenshots # regenerate screenshots/ (README images) from it
make run         # nested gnome-shell (logs to this terminal)
make pack        # release zip
```

CI runs schemas, test, lint, eslint, validate, i18n-check and docs-check. All of them take about 10 s
and print little, so run them directly, before every commit:

```bash
NO_COLOR=1 make schemas test lint eslint validate i18n-check docs-check
```

New tests mirror the source path
(`lib/x.js` → `tests/lib/x.test.js`); shared fixtures live in
`tests/_harness.js`.

### Live check

Shell-bound code is checked in the headless shell. The short loop (every subcommand, fake-data variable
and gotcha is in `docs/development/headless.md`):

```bash
tools/headless.sh start --fake-pct 40        # fake data; without it the vendors really fetch
tools/headless.sh popup open
tools/headless.sh shot-popup NAME            # tmp/screenshots/NAME.png: look at it, then delete it
tools/headless.sh set KEY VALUE              # a setting, VALUE in GVariant text; `refresh [ID]` fetches now
tools/headless.sh prefs --page popup         # then shot-window NAME
tools/headless.sh status                     # JS error count; `log 'JS ERROR'` shows them
tools/headless.sh stop                       # always, when done
```

JS changes need `stop` + `start`; `reload` only reruns `enable()` on the same code.

### Tools with side effects

- `tools/new-vendor.py ID Label SHORT` edits about ten tracked files and has no dry run: start from a
  clean tree, then follow the TODO list it prints.
- `make screenshots` stops a running headless shell and overwrites `screenshots/`. Needs `jq`, Pillow
  and Chrome; look at the three images before committing.
- `tools/smoke-anthropic-refresh.js --force` refreshes the real OAuth token and rewrites
  `~/.claude/.credentials.json`. Agents never run it with `--force`; only the user does.

### Project agents

`.claude/agents/` has three that run in the background and return only a short report. Do the task
inline when it is a command or two.

- `live-check`: checks a change in the headless shell against the criteria you give it. One at a time,
  and not while you use the headless shell yourself.
- `upstream-triage`: steps 1 to 4 of "Upstream sync" below.
- `i18n-translator`: template, all eight catalogs and `i18n-check`, once the English strings are final.

## Architecture

- `extension.js` builds the pure `lib/controller.js` once (config, poll timer, results, trends,
  incidents, context scans; shell parts injected) and the view `ui/indicator.js` (rebuilt alone when
  the panel position changes, repainting from the controller), owns the `toggle-menu` keybinding, and
  releases all of it in `disable()`.
  Everything created must be released on disable (widgets, GLib sources, signals, Soup session).
- **Vendor adapters.** The indicator never branches per vendor. `lib/vendors/registry.js` maps an id
  to a uniform adapter; what only some vendors have is an adapter capability (`statusPage`,
  `contextSessions`, `activityDir`, `errorPlan`, `errorTexts`) with a default in `vendorAdapter()`, never an id check. Each vendor is `lib/vendors/<vendor>/` with `adapter.js`, `main.js` (fetch via
  `runFetch()` in `fetch-common.js`, never throws), `parser.js` and `section.js` (both pure), plus
  `windows.js` (its usage windows, read through `window-common.js`) where it has any. Shared
  helpers sit flat in `lib/vendors/`. A vendor's `meta.js` descriptor gives its label, `readConfig()` entry
  and its prefs page. Adding a vendor also means `lib/vendors.js` (append last: gschema enum order),
  gschema keys (`tests/lib/vendors/meta.test.js` checks them) and an icon:
  `tools/new-vendor.py ID Label SHORT` scaffolds all of it and prints what is left.
- **Data flow.** `FetchResult` is `{ok:true, snapshot, stale, ...}` | `{ok:false, kind:'loading'}` |
  `{ok:false, kind:'error', code, status?, message?, ...}`; that error shape (`FetchError`, in
  `lib/fetch-error.js`) is also a stale result's `lastError`. Rendered as panel segments (`lib/panel-segments.js`) and
  popup sections (`buildSection` → `ui/vendorSection.js`, which owns no prose).
- **Config.** GSettings is the only source of truth, read through `lib/config.js` `readConfig()`;
  resolution helpers in `lib/config-resolve.js`. `primary-vendor` is the default, `active-vendor` the
  scroll/click selected one.
- **Secrets.** Inline API keys and the custom extra headers (each vendor's `META.secrets`) live in
  the keyring through `lib/secret-store.js`, the only `gi://Secret` user, which never prompts;
  GSettings lists them in `keyring-secrets` and `lib/secrets.js` lays them over what `readConfig()` reads.
- **Cache.** `lib/cache.js`: per-vendor dir with payload + `.last_error` / `.retry_after`, plus the owners' `.notified` / `.trend` through `readText` / `writeText`; storage only, no policy.
  Payload is always the projected snapshot; bump the vendor's `CACHE_VERSION` when
  its shape changes.
- **HTTP.** `lib/http.js` is the only Soup user, async. Never block the main loop.
- **Prefs** run in a separate process: `prefs.js` + `prefs/`, pure modules only (no adapter registry).
  A new top-level dir needs `--extra-source` in `make pack`.

## Documentation (`docs/`)

`docs/` is the project knowledge base, in English, as plain markdown (Open Knowledge Format, OKF 0.2).
Start at `docs/index.md`; areas are `architecture/`, `features/`, `vendors/`, `development/`. Read the
relevant concept before changing that part of the code.

Keep it in sync by hand when a change alters documented behavior (no OKF tooling needed):

- One concept per file. Each starts with YAML frontmatter: `type` (required; reuse `Project`,
  `Component`, `Contract`, `Behavior`, `Vendor`, `Playbook`, `Convention`), `title`, `description`
  (quote it if it contains `: `), `tags` (reuse existing ones), `generated` (`by:` who wrote it, e.g.
  `human:<id>` or `claude/<model>`; `at:` ISO datetime, bump it on edit) and `sources` (`id`, `title`,
  `resource`: a repo-relative code path, or a GitHub URL for `.md` files outside `docs/`).
- Cite a claim with a footnote on the source id (`text.[^cache]`); link other concepts with absolute
  bundle paths (`[cache](/architecture/cache.md)`).
- `index.md` files have no frontmatter (except the root one, which only carries `okf_version: "0.2"`)
  and list every concept in their directory as `* [Title](file.md) - description`. Update the listing
  when adding, renaming or removing a file.
- Add a dated `## YYYY-MM-DD` entry, newest first, to `docs/log.md` saying what changed.
- Document only what is in git; capture the why and cross-module behavior, not what one file says.

## Upstream sync

When asked to check or update from the upstream Rust project, get the list of changes this way,
never from memory or from the GitHub release notes alone:

1. Read the last synced tag in `docs/development/upstream-sync.md` ("The last synced tag is vX.Y.Z").
2. Run `make upstream-diff FROM=<that tag>`. It clones or fast-forwards the upstream into
   `tmp/ai-usagebar-rust` (gitignored) and prints the CHANGELOG entries since the tag, the commits
   and files touching code this port mirrors, and a count of the rest. `PORTED` in
   `tools/upstream-diff.sh` takes the vendors from `lib/vendors/` and lists the shared modules by hand; add a missing one first.
3. Triage every CHANGELOG entry into: worth porting, already covered here, or not applicable
   (macOS, Windows, TUI, tray, KDE, XFCE, packaging, vendors this port lacks, the GNOME desktop
   widget, which was not adopted). For each candidate read the upstream diff in the clone
   (`git -C tmp/ai-usagebar-rust show <sha>`) and the local code it maps to before classifying it.
4. Report that triage and stop (the `upstream-triage` agent does steps 1 to 4). Implement only what the user then picks.
5. After porting, or when nothing applies: set the new last synced tag in
   `docs/development/upstream-sync.md`, add the `docs/log.md` entry ("Upstream sync to vX.Y.Z",
   with what was ported and what was left out and why), cite `(upstream vX.Y.Z)` in the
   `CHANGELOG.md` entry of a ported change, and check that the provider status component names
   still exist on the live status pages.

## Rules

- **Pure modules stay `gi://`-free**, gettext included: they take an injected `_ = (s) => s` (and
  `ngettext`). Pure code must have tests; shell-bound code is checked live with `tools/headless.sh`
  (`start --fake-pct 40`, `probe`, `shot`, `log`; `stop` + `start` after JS changes).
  Dev env overrides: `AI_USAGEBAR_FAKE_PCT`, `AI_USAGEBAR_FAKE_PCT_<KIND>` (`_WEEKLY`, `_CREDITS`...), `AI_USAGEBAR_FAKE_ELAPSED`,
  `AI_USAGEBAR_FAKE_TREND`, `AI_USAGEBAR_FAKE_ERROR`, `AI_USAGEBAR_FAKE_DELAY_MS`, `AI_USAGEBAR_PREFS_PAGE`.
  README images: `make screenshots` (`tools/screenshots/`).
- **i18n.** Strings are `_('plain literal')`, never template literals; interpolate with `vformat()`
  from `lib/format.js`. After adding a string: `make pot`, `make update-po`, translate
  (`make i18n-todo`, then `tools/i18n.sh fill FILE` with `{msgid: {lang: text}}`), `make i18n-check`.
  `fill` silently skips plurals and msgids that do not match: run `make i18n-todo` again after it, and
  edit plurals in the `.po` by hand. Brand names, `{tokens}` and `%s` stay
  untranslated. Reuse existing catalog terms.
- No legacy `imports.*` syntax (lint enforces).
- **No em dash (U+2014) anywhere**: code, strings, translations, docs, commits.
- Commits are Conventional Commits; never cite PRD stories (`US-001`). PRs follow
  `.github/pull_request_template.md`.
- Comments only for a non-obvious why; keep them short.
- Never commit or `cat` credential files (`*.credentials.json`, `auth.json`); use `jq 'keys'`.
- Never claim "verified" from code reading alone.
