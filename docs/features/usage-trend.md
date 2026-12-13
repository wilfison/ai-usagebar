---
type: Behavior
title: Usage trend
description: A line of recent readings under each usage window, sampled on fresh fetches into the vendor's cache and drawn once there are three.
tags: [cache, pure-modules]
generated:
  by: claude/opus-5-5
  at: 2026-12-13T18:20:00Z
sources:
  - id: trend
    title: lib/trend.js
    resource: lib/trend.js
  - id: trend-line
    title: lib/trend-line.js
    resource: lib/trend-line.js
  - id: store
    title: lib/trend-store.js
    resource: lib/trend-store.js
  - id: vendor-store
    title: lib/vendor-store.js
    resource: lib/vendor-store.js
  - id: vendor-source
    title: lib/vendor-source.js
    resource: lib/vendor-source.js
  - id: card
    title: ui/cardRows.js
    resource: ui/cardRows.js
  - id: sparkline
    title: ui/sparkline.js
    resource: ui/sparkline.js
  - id: upstream
    title: upstream src/history.rs (v1.54.0)
    resource: https://github.com/akitaonrails/ai-usagebar/blob/v1.54.0/src/history.rs
---

# Overview

With *Show usage trend* on (`usage-trend`, the default), each usage window in the popup gets a small line of its recent readings beside the [pace](/features/pace.md) footnote, scaled to their own range, in the dimmed text colour.[^sparkline] It is drawn once a window has three samples.[^trend-line] Beside it the footnote wraps rather than being cut short, since the popup's width is fixed.[^card]

# Sampling

Upstream samples only when its menu opens, since its extension runs a binary on demand. This port already polls in the background, so every **fresh** fetch records one sample (not a stale fallback or a TTL cache hit, the same rule as [notifications](/features/notifications.md)). A cached result only loads the file once, so the line is back right after a shell restart.[^store] Samples come from each adapter's `notifyRows()` and are matched to a window row by its title; a test keeps the two in step for every vendor.[^vendor-store]

The limits are upstream's:[^trend][^upstream]

- A series is one window row and keeps the reset of its last reading. Vendors jitter that instant between fetches and rolling windows slide it, so only a reset moved by more than 90 minutes either way from the last reading (the [notifications](/features/notifications.md) tolerance), or one that appears or disappears, starts a new series.
- A sample within 10 s of the last one replaces it, so a burst of refreshes does not flatten the line.
- 20 points kept per series, the last 12 drawn; points older than 8 days dropped, also when the file is read, and so are points over an hour in the future. A clock stepped back by less than that keeps the history, and samples taken meanwhile are appended in order.
- Two windows with the same key (scoped windows the vendor names alike) keep separate series, paired with their rows in order.
- At most 64 series per vendor, the least recently sampled dropped first.

# Storage

The samples live in the vendor's [cache](/architecture/cache.md) directory as `.trend` (JSON, written atomically), which a payload write keeps. Reads and writes for one vendor are chained so they never interleave, in the pure `TrendStore`;[^store] the disk and the fake-data rule come from the [controller](/architecture/controller.md)'s `VendorSource`.[^vendor-source] A malformed, oversized or unreadable file reads as an empty history, which the next sample overwrites. With the option off nothing is read, written or drawn, and the history held in memory is dropped; the file stays until the next sample overwrites it. Turning it back on reloads the file for every card that has a result, without waiting for a fetch.[^vendor-store] Samples of `AI_USAGEBAR_FAKE_PCT` (or `AI_USAGEBAR_FAKE_PCT_<KIND>`) data start from an empty history (or, with `AI_USAGEBAR_FAKE_TREND`, a seeded rising line), are drawn, and are never written.[^vendor-source]
