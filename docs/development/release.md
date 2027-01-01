---
type: Playbook
title: Release
description: A release bumps two version fields, adds a CHANGELOG entry, commits, pushes an annotated tag, and CI publishes the zip.
tags: [distribution]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T19:33:10Z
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
- **A published release does not change.** When the tag already has a release, whatever assets it holds, a `workflow_dispatch` re-run refreshes the notes and fails with `::error::`: nothing is uploaded, replaced or deleted. Only a draft, what a run cut short during the upload leaves, is deleted and made again. The way out of a release that went wrong is a new version.

# A bad release

A release that is broken, or that someone else published, is installed by every click on **Update** for as long as it is the latest one. In this order:

1. Take it out of `latest` at once: `gh release edit v<previous> --latest`, or `gh release delete v<bad>`.
2. If the cause was the account or a token, revoke the tokens and the sessions before publishing anything.
3. Publish the fix under a **higher** version: the tag of a published release cannot be used again, even once the release is deleted, and the extension refuses a version older than the one it has.
4. Whoever installed the bad one leaves it only through that new version; taking it out of `latest` does not reach them.
