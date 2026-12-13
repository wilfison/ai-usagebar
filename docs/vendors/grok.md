---
type: Vendor
title: Grok (xAI)
description: Prepaid credit of an xAI API team, read from the Management API with a management key, with an optional user-set balance tank.
tags: [api-key, vendors]
generated:
  by: claude/opus-5-5
  at: 2026-12-13T02:26:33Z
sources:
  - id: main
    title: lib/vendors/grok/main.js
    resource: lib/vendors/grok/main.js
  - id: parser
    title: lib/vendors/grok/parser.js
    resource: lib/vendors/grok/parser.js
  - id: team
    title: lib/vendors/grok/team.js
    resource: lib/vendors/grok/team.js
  - id: meta
    title: lib/vendors/grok/meta.js
    resource: lib/vendors/grok/meta.js
  - id: adapter
    title: lib/vendors/grok/adapter.js
    resource: lib/vendors/grok/adapter.js
---

# Overview

The prepaid credit, in US dollars, of a team on the xAI API (console.x.ai). It is not the SuperGrok or X subscription: that weekly pool is another bill, which upstream reads as `supergrok` through the Grok CLI login and this port does not have. Off by default.[^meta] A port of upstream `src/grok/`; live, only the 401 of a bad key was checked, never a balance.

The credential is a **management key** (console.x.ai, Settings, Management Keys), from `XAI_MANAGEMENT_KEY` or the prefs. The inference key that calls the models is refused, so the preferences group says which one to use.[^meta]

# Requests

`GET https://management-api.x.ai/v1/billing/teams/{team}/prepaid/balance` with a Bearer key. The team is `grok-team-id` when set; otherwise `GET /auth/management-keys/validation` is asked first, so each fetch makes two requests.[^main] A failure of the first one is the failure of the fetch.

What the validation answer means depends on the key's `scope`:[^team]

| Scope | Team |
| --- | --- |
| `SCOPE_TEAM`, or none (older answers) | `scopeId`, else `teamId` |
| `SCOPE_ORGANIZATION` | `teamId` only: `scopeId` is the organization there. Without one, an error asks for the Team ID |
| Anything else | An error that asks for the Team ID |

`grok-team-id` is in `refetchOn`, so a new id is fetched at once. Its preferences row has an apply button and a check (`isTeamId()`), so the id is saved whole, never letter by letter.[^meta] Only a UUID is accepted, there and again before the request: the API answers any other shape with a bare HTTP 400 (`Invalid uuid.`, seen live).[^team]

# Parsing

`total.val` is a string of US cents in an inverted ledger: a top-up is negative, so the balance is `-cents / 100`.[^parser] The sign follows the xAI docs example as upstream reads it; upstream also marks it as not confirmed on a live account. A missing, empty or non-numeric `val` is a schema error, never $0.00.

# Cache

Bound to the team id (`auto` when the key names it) and to a fingerprint of the key ([cache](/architecture/cache.md)), so another team or key never shows the old balance, fresh or stale. `CACHE_VERSION` is 1.[^parser]

# Display

Severity follows the money scale shared with DeepSeek (`balanceSeverity()`). `grok-display-limit` sets a balance tank exactly as for [DeepSeek](/vendors/deepseek.md): a consumption bar, `{session_pct}`/`{grok_pct}` and severity from the consumed share.[^parser][^adapter] The card does not say that an empty balance blocks the API, as Moonshot's does: neither the xAI docs upstream cites nor upstream says so. Tokens are listed in [label placeholders](/features/label-placeholders.md).
