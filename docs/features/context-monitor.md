---
type: Behavior
title: Context monitor
description: Optional scan of the newest Claude Code transcripts to show each session's context window usage in the Anthropic section.
tags: [privacy]
generated:
  by: claude/opus-5-5
  at: 2026-12-05T23:00:00Z
sources:
  - id: parser
    title: lib/context/parser.js
    resource: lib/context/parser.js
  - id: scan
    title: lib/context/scan.js
    resource: lib/context/scan.js
---

# Overview

`lib/context/parser.js` is the pure transcript-tail parser;[^parser] `lib/context/scan.js` (async Gio) walks `~/.claude/projects` and reads the tails of the 8 newest sessions, bounded to 10 000 walked entries and 2 MiB per tail.[^scan]

The [controller](/architecture/controller.md) scans only while `context-enabled` is on and only for an `ok` result of an adapter declaring `contextSessions` (only [Anthropic](/vendors/anthropic.md)), passing the scan to `buildSection` as `meta.sessions`. A session's reading is the latest assistant response's input plus cache tokens; the notices Claude Code writes itself (a usage limit, an API error) are assistant records from the model `<synthetic>` with all-zero usage, so they are skipped and leave the previous reading and model in place.[^parser] A default window size, and optional per-model sizes, turn token counts into percentages. The per-model JSON is checked in the preferences (`validateModelWindows()`), and only a valid text is saved.
