# CLAUDE.md

Caveman file. Short word. Big detail live in `docs/`. Read doc before touch code.

## What this

GNOME Shell extension. GJS, ES modules, shell 47 to 51. Show AI plan usage in top panel.
Port of Rust [ai-usagebar](https://github.com/akitaonrails/ai-usagebar). No build step.

This checkout NOT the installed extension. Edit here, running shell not change. Check in headless shell.

More: [overview](docs/overview.md). All docs: [index](docs/index.md).

## Commands

Before every commit, run all gates. About 10 s:

```bash
NO_COLOR=1 make schemas test lint eslint validate i18n-check docs-check
```

- `make` list all targets.
- One test: `gjs -m tests/lib/vendors/anthropic/parser.test.js`.
- `make eslint` need `npm ci` first.

Look at change live:

```bash
tools/headless.sh start --fake-pct 40   # no fake flag = real fetch
tools/headless.sh popup open
tools/headless.sh shot-popup NAME       # tmp/screenshots/NAME.png: look, then delete
tools/headless.sh status                # JS error count; `log 'JS ERROR'` show them
tools/headless.sh stop                  # always, when done
```

JS change need `stop` + `start`. `reload` keep old code.

## Where to read

| Touch this | Read this |
| --- | --- |
| `extension.js`, `enable()` / `disable()` | [lifecycle](docs/architecture/lifecycle.md) |
| `lib/controller.js`, poll | [controller](docs/architecture/controller.md) |
| `ui/`, panel, popup | [panel and popup](docs/architecture/panel-and-popup.md) |
| `lib/vendors/`, new vendor | [vendor adapters](docs/architecture/vendor-adapters.md), [one doc per vendor](docs/vendors/index.md) |
| Fetch, `FetchResult`, errors | [fetch pipeline](docs/architecture/fetch-pipeline.md) |
| `lib/cache.js`, `CACHE_VERSION` | [cache](docs/architecture/cache.md) |
| `lib/http.js` | [HTTP](docs/architecture/http.md) |
| GSettings, `readConfig()` | [config](docs/architecture/config.md) |
| API keys, keyring | [secrets](docs/architecture/secrets.md) |
| `prefs.js`, `prefs/` | [prefs](docs/architecture/prefs.md) |
| `ui/desktopWidget.js`, `ui/widget*.js`, `lib/widget-model.js` | [desktop widget](docs/features/desktop-widget.md) |
| Pace, trend, notifications, other features | [features](docs/features/index.md) |
| Tests | [testing](docs/development/testing.md) |
| `tools/headless.sh`, `AI_USAGEBAR_*` fake data | [headless](docs/development/headless.md) |
| Strings, `po/` | [i18n](docs/development/i18n.md) |
| README images | [screenshots](docs/development/screenshots.md) |
| `docs/` | [knowledge base](docs/development/knowledge-base.md) |
| Release | [release](docs/development/release.md) |
| Upstream Rust | [upstream sync](docs/development/upstream-sync.md) |

## Rules

Code ([conventions](docs/development/conventions.md)):

- Pure module no import `gi://`, no gettext. Take injected `_`. Pure code must have test.
- `disable()` release all: widgets, GLib sources, signals, Soup session.
- No vendor id check in indicator. Use adapter capability.
- Only `lib/http.js` use Soup. Only `lib/secret-store.js` use `gi://Secret`. Never block main loop.
- Snapshot shape change: bump vendor `CACHE_VERSION`.
- New vendor go last in `lib/vendors.js`. Enum order matter.
- `prefs/` run in own process. Pure modules only, no adapter registry.
- New top-level dir need `--extra-source` in `make pack`.
- No `imports.*`. Comment only for hidden why. Short.

Text:

- **No em dash (U+2014) anywhere**: code, strings, translations, docs, commits.
- String is `_('plain literal')`. No template literal. Fill with `vformat()`.
- New string: translate all eight catalogs. `fill` skip plurals in silence, so run `make i18n-todo` again.
- Behavior change: update doc and `docs/log.md` too.

Git:

- Conventional Commits. Never cite PRD story (`US-001`).
- PR follow `.github/pull_request_template.md`.

Truth:

- Never say "verified" from reading code only. Run it.

## Danger

- Never commit or `cat` credential file (`*.credentials.json`, `auth.json`). Use `jq 'keys'`.
- Agent never run `tools/smoke-anthropic-refresh.js --force`. It change real OAuth token. Only user run.
- `tools/new-vendor.py` edit about ten files, no dry run. Start from clean tree.
- `make screenshots` stop headless shell and overwrite `screenshots/`. Look at images before commit.

## Upstream sync

Follow [steps](docs/development/upstream-sync.md). Never from memory, never from release notes alone.
Report triage, then stop. User pick. Only then port.

## Agents

In `.claude/agents/`. Run in background, give short report. Small task: do self, no agent.

- `live-check`: look at change in headless shell. One at a time. Not while you use headless shell.
- `upstream-triage`: upstream sync steps 1 to 4.
- `i18n-translator`: all catalogs, once English text final.
