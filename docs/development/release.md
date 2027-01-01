---
type: Playbook
title: Release
description: A release bumps two version fields, adds a CHANGELOG entry, commits, pushes an annotated tag, and CI publishes the zip.
tags: [distribution]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T19:26:40Z
sources:
  - id: skill
    title: release skill
    resource: https://github.com/wilfison/ai-usagebar/blob/main/.claude/skills/release/SKILL.md
  - id: workflow
    title: release workflow
    resource: .github/workflows/release.yml
---

# Steps

The `.claude/skills/release/` skill drives this end to end;[^skill] the manual equivalent:

1. Preflight on a clean, synced `main`: `make test && make lint && make eslint && make validate && make i18n-check && make docs-check && make pack`.
2. Bump: `python3 .claude/skills/release/scripts/bump.py <major|minor|patch> [--write]`. It updates `version-name` (semver) and `version` (GNOME integer, always +1) in `metadata.json`. `package.json`'s version is unused.
3. Add `## [<version-name>] - <YYYY-MM-DD>` to `CHANGELOG.md` (Keep a Changelog: Added, Changed, Deprecated, Removed, Fixed, Security), user-facing sentences.
4. `git commit -m "chore(release): v<version-name>"` with only `metadata.json` and `CHANGELOG.md`.
5. `git tag -a v<version-name> -m "Release <version-name>"` (annotated), then push commit and tag.

# CI

The tag push triggers `.github/workflows/release.yml`.[^workflow] It fails if the tag does not match `version-name`. GitHub is the only distribution channel ([overview](/overview.md)); installed copies learn of it through the [update check](/features/update-check.md), and can install the zip from it on a click, so the workflow is the root of trust for every installed copy.

- **Two jobs.** `check` has `contents: read`: it runs `npm ci`, ESLint and the other CI gates, and the tag check. `release` (`needs: check`) has `contents: write` and runs no `npm`, `npx` or `setup-node`: it checks out, installs the system packages, extracts `gnome-extensions`, runs `make pack`, writes the `.sha256` and publishes the GitHub release, whose body is the matching CHANGELOG section followed by install steps, checksums and a diff link.
- **Pinned actions.** Every `uses:` names a full commit SHA, with the tag in a comment (`actions/checkout@<sha> # v7.0.1`). Dependabot (`github-actions`, monthly) proposes the bumps. Checkouts set `persist-credentials: false`. `ci.yml` follows the same rule, with the same SHAs and `contents: read`.
- **Immutable assets.** There is no `--clobber`. A `workflow_dispatch` re-run against a tag whose release already has the zip and the `.sha256` updates the notes, leaves the files alone and fails with `::error::`. The two go up only together: a rebuilt zip is not byte-identical (entry times), so a release holding just one of them fails the run, and that one is deleted by hand before re-running. A release with neither gets both.
