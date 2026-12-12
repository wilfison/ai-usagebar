---
type: Behavior
title: Context monitor
description: Optional scan of the newest Claude Code transcripts and session state files, to show each session's context window usage and how many sessions are working or waiting in the Anthropic section.
tags: [privacy]
generated:
  by: claude/opus-5-5
  at: 2026-12-12T18:29:57Z
sources:
  - id: parser
    title: lib/context/parser.js
    resource: lib/context/parser.js
  - id: scan
    title: lib/context/scan.js
    resource: lib/context/scan.js
  - id: activity
    title: lib/context/activity.js
    resource: lib/context/activity.js
  - id: activity-scan
    title: lib/context/activity-scan.js
    resource: lib/context/activity-scan.js
  - id: context-store
    title: lib/context-store.js
    resource: lib/context-store.js
---

# Overview

`lib/context/parser.js` is the pure transcript-tail parser;[^parser] `lib/context/scan.js` (async Gio) walks `~/.claude/projects` and reads the tails of the 8 newest sessions, bounded to 10 000 walked entries and 2 MiB per tail.[^scan]

The [controller](/architecture/controller.md)'s `ContextStore` scans only while `context-enabled` is on and only for an `ok` result of an adapter declaring `contextSessions` (only [Anthropic](/vendors/anthropic.md)), and the scan reaches `buildSection` as `meta.sessions`.[^context-store] A session's reading is the latest assistant response's input plus cache tokens; the notices Claude Code writes itself (a usage limit, an API error) are assistant records from the model `<synthetic>` with all-zero usage, so they are skipped and leave the previous reading and model in place.[^parser] A default window size, and optional per-model sizes, turn token counts into percentages. The per-model JSON is checked in the preferences (`validateModelWindows()`), and only a valid text is saved.

# Session activity

The same option also shows how many Claude Code sessions are working and how many wait on the user, as the first line under the Sessions heading ("2 working · 1 waiting for you"); idle adds no line. It is the port of upstream `src/context/activity.rs` (v1.34.0), Linux only.[^activity]

Claude Code keeps one `sessions/<pid>.json` per running interactive session beside its credentials file, so the directory is the parent of the Anthropic credentials path plus `sessions` (the adapter capability `activityDir(config)`); `CLAUDE_CONFIG_DIR` is not read, as upstream. `lib/context/activity-scan.js` (async Gio) reads it: only regular files named `<digits>.json`, never a symlink, at most 8 KiB each, 256 files and 4096 walked entries.[^activity-scan] The surface is undocumented, so a file that does not read as expected is skipped without hiding the others. A session counts when its `pid` is the file name's, it is interactive (`kind` absent or `interactive`, `entrypoint` not starting with `sdk`), it was written on this system (`pidDomain`), and its `status` is `busy` (working) or `waiting`.[^activity]

The file outlives a killed Claude Code, so a session counts only while its process runs: `/proc/<pid>/stat` must show a state other than `Z` or `X` and, when the file records `procStart`, the same start time (field 22, counted from the last parenthesis since a command name may hold its own), which rejects a pid the kernel gave to another process.[^activity] Only a busy or waiting session is checked. Nothing is ever written or removed.

A state changes in seconds and a refresh comes every few minutes, so the [controller](/architecture/controller.md) reads the activity with each context scan and again when the popup opens (`rescanActivity()`, one read at a time), and tells the view only when a count moved. There is no timer and no panel placeholder: the figure is fresh when looked at.
