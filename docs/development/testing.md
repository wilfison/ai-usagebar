---
type: Playbook
title: Testing
description: Pure modules get gjs unit tests mirroring the source path; gi-bound code is checked live and the steps written down.
tags: [testing, pure-modules]
generated:
  by: claude/opus-5-5
  at: 2026-12-13T19:12:32Z
sources:
  - id: run
    title: tests/run.js
    resource: tests/run.js
  - id: harness
    title: tests/_harness.js
    resource: tests/_harness.js
  - id: contract
    title: tests/lib/vendors/contract.test.js
    resource: tests/lib/vendors/contract.test.js
  - id: ci
    title: CI workflow
    resource: .github/workflows/ci.yml
  - id: dependabot
    title: Dependabot config
    resource: .github/dependabot.yml
---

# The boundary

What a module imports decides how it is tested:

- **Pure JS** (parsers, quota math, formatters, severity/pacing/countdown, vendor `parser.js` and `section.js`, config resolution, OAuth/JWT helpers): automated tests. Gio/Soup code that runs under bare `gjs -m` is unit-tested too: `lib/http.js` against `tests/_http-server.js`, `lib/cache.js`, `lib/gio-file.js`, and every vendor `main.js` in `main.test.js`. A new pure module without a matching test file is incomplete.
- **Shell-bound** (`St`, `PanelMenu`, `Main.panel`, `resource:///` imports, GLib timeouts in the UI, `GObject.registerClass` widgets): checked live with the [headless shell](/development/headless.md) or `make run`, and the exact steps recorded. On Wayland JS cannot hot-reload in-session.

Never claim "verified" from code reading alone; say what could not be tested.

# Running

```bash
make test                                            # whole suite (NO_COLOR=1 for plain output)
gjs -m tests/lib/vendors/anthropic/parser.test.js    # one file
make watch                                           # rerun on change (inotify-tools)
```

New tests mirror the source path (`lib/vendors/zai/parser.js` → `tests/lib/vendors/zai/parser.test.js`). Only the harness's own tests (`_assert.test.js`, `_harness.test.js`) stay at the top of `tests/`. `tests/run.js` discovers `*.test.js` recursively and runs each as an isolated `gjs -m` subprocess;[^run] each file ends with `system.exit(summary())`. Shared fixtures (`runSync`, `httpStub`, `routeStub`, `res`, `withTempDir`, `withCacheHome`, `backdate`, `fakeJwt`, `testSettings(overrides)` / `extensionSchema()` for GSettings on a private memory backend, `memSecretStore()` for the keyring, and `fakeTimers()` for timers the test fires) are in `tests/_harness.js`.[^harness] `tests/lib/secret-store.test.js` reruns itself under `dbus-run-session` with its own gnome-keyring, and reports zero tests where there is none.

`tests/lib/vendors/contract.test.js` loops over every registered adapter: its fake snapshot, after `display()`, must fill the shared tokens, render the default `bar-format` with no unresolved token and no bare `%`, build a section, and give well formed notify rows (a `windowMs` is positive).[^contract] A new vendor is covered without editing it; a response shape the fake does not reach (Mistral with no API budget) goes in its edge list.

# CI gate

`.github/workflows/ci.yml` runs `make schemas`, `make test`, `tools/lint.sh`, `npx eslint .`, `make validate`, `make i18n-check` and `make docs-check` on every PR and every push to `main`.[^ci] The [release](/development/release.md) workflow re-runs the same gate.

Dependabot opens at most one PR a month for the npm tooling and one for the GitHub Actions, which go through this gate.[^dependabot]
