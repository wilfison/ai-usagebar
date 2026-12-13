---
type: Convention
title: Conventions
description: "Repository rules that are not enforced by a compiler: imports, punctuation, comments, commits and credentials."
tags: [pure-modules]
generated:
  by: claude/opus-5-5
  at: 2026-12-13T18:57:07Z
sources:
  - id: lint
    title: tools/lint.sh
    resource: tools/lint.sh
  - id: eslint
    title: eslint.config.js
    resource: eslint.config.js
  - id: pr
    title: PR template
    resource: https://github.com/wilfison/ai-usagebar/blob/main/.github/pull_request_template.md
---

# Code

- Stay on the GNOME ESM surface: `gi://` and `resource:///org/gnome/shell/…` imports, no legacy `imports.*`. `tools/lint.sh` rejects `imports.*`, missing trailing newlines and SPDX headers.[^lint]
- Pure modules stay `gi://`-free, gettext included ([i18n](/development/i18n.md), [testing](/development/testing.md)). ESLint enforces it: `no-restricted-imports` refuses `gi://` and `resource:///` in `lib/` outside the gi-bound list `GI_BOUND_LIB` in `eslint.config.js`.[^eslint]
- ESLint keeps the other import limits too: Soup only in `lib/http.js` and Secret only in `lib/secret-store.js`; no GTK, Gdk or Adw in `extension.js` / `ui/`; no adapter registry, vendor adapter, `lib/http.js`, `ui/` or Shell module or library in `prefs.js` / `prefs/`. A dynamic `import()` of `gi://` or `resource://` is refused, as these limits do not see it; only `lib/secret-store.js` has one, since libsecret may be missing. `tests/` and `tools/` are free.[^eslint]
- Formatting rules come from `@stylistic/eslint-plugin`: ESLint is dropping its own.[^eslint]
- Outside `tests/`, a file holds at most 200 lines of code, a function 50, with a complexity of at most 20; comments and blank lines are not counted, so a comment is never cut to fit. ESLint enforces it, with no exempted file: split one that outgrows a limit.[^eslint]
- A vertical `St.BoxLayout` sets `layout_manager.orientation` after construction (`column()` in `ui/cardRows.js`). The `vertical` property was removed in GNOME 51 and `orientation` only exists from 48, so neither works as a constructor property across 47 to 51; the layout manager's own property does. `tools/lint.sh` rejects `vertical:` in shell and prefs code.[^lint]
- Comments are a last resort: only for a non-obvious why (a workaround, an invariant, a gotcha), short.
- **No em dash (U+2014) anywhere**: code, strings, translations, docs, commits. Use a comma, colon, parentheses or a new sentence.

# Commits and PRs

- Conventional Commits (`feat(panel): …`), with a co-author line when an agent wrote them.
- Never cite PRD stories (`US-001`) or PRDs: they live in the gitignored `tasks/`. Older history does, new commits must not.
- PR descriptions follow `.github/pull_request_template.md`.[^pr]

# Credentials

`*.credentials.json` and `*.compiled` are gitignored; never commit real tokens (the Codex `auth.json` lives outside the repo, in `~/.codex/`). Do not `cat` credential files; inspect with `jq 'keys'`.
