---
type: Convention
title: Knowledge base
description: How to write and update the concepts in docs/, plain markdown in the Open Knowledge Format that make docs-check verifies.
tags: [testing]
generated:
  by: claude/opus-5-5
  at: 2026-12-12T20:06:28Z
sources:
  - id: check
    title: tools/docs-check.py
    resource: tools/docs-check.py
---

# Overview

`docs/` is the project knowledge base, in English, as plain markdown (Open Knowledge Format, OKF 0.2). Read the relevant concept before changing that part of the code, and update it by hand when a change alters documented behavior; no OKF tooling is needed. `make docs-check` is the CI gate.[^check]

Document only what is in git. Capture the why and the cross-module behavior, not what one file says.

# Writing a concept

- One concept per file. Each starts with YAML frontmatter:[^check]
  - `type`, required; reuse `Project`, `Component`, `Contract`, `Behavior`, `Vendor`, `Playbook` or `Convention`.
  - `title` and `description` (quote it if it contains `: `).
  - `tags`; reuse existing ones.
  - `generated`: `by:` who wrote it (`human:<id>` or `claude/<model>`) and `at:` an ISO datetime, bumped on every edit.
  - `sources`, each with `id`, `title` and `resource`: a repo-relative code path, or a GitHub URL for `.md` files outside `docs/`.
- Cite a claim with a markdown footnote on the source id, defined at the end of the file.
- Link other concepts with absolute bundle paths, such as [cache](/architecture/cache.md).

# Indexes and log

- `index.md` files have no frontmatter, except the root one, which only carries `okf_version: "0.2"`. Each lists every concept of its directory as a bullet with the linked title, ` - ` and the description: update it when adding, renaming or removing a file.
- `docs/log.md` gets an entry saying what changed, under a `## YYYY-MM-DD` heading, newest first, one heading per day.

[^check]: [tools/docs-check.py](../../tools/docs-check.py)
