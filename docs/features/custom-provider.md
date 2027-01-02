---
type: Component
title: Custom provider
description: Turns any GET JSON endpoint into a vendor through a user mapping of RFC 6901 JSON Pointers, validated in prefs and at fetch time.
tags: [vendors, errors]
generated:
  by: claude/opus-5-6
  at: 2027-01-02T16:55:53Z
sources:
  - id: parser
    title: lib/vendors/custom/parser.js
    resource: lib/vendors/custom/parser.js
  - id: readings
    title: lib/vendors/custom/readings.js
    resource: lib/vendors/custom/readings.js
  - id: mapping
    title: lib/vendors/custom/mapping.js
    resource: lib/vendors/custom/mapping.js
  - id: pointer
    title: lib/json-pointer.js
    resource: lib/json-pointer.js
---

# Overview

The custom provider maps a user-chosen endpoint through `lib/json-pointer.js` (RFC 6901)[^pointer] with its configuration checked in `lib/vendors/custom/mapping.js` (`validateMapping`, `urlProblem`, `parseExtraHeaders`, `authHeaderOf`)[^mapping] and the response projected in `lib/vendors/custom/parser.js` (`parseUsage`),[^parser] which reads each value through `values.js`; `readings.js` gives the panel badge (`shortCode`) and the placeholders.[^readings] Its display name comes from the config, so `vendorLabel(id, config)` takes an optional config.

# Mapping

The user documentation of the mapping, with a worked example, is [custom provider setup](/features/custom-provider-setup.md). The rules that matter for code:

- A metric has either `used` + `limit` or a single `percent`; numbers may be numeric strings.
- `resetsAt` takes RFC 3339 or a Unix epoch (s or ms); `resetsAfterSeconds` the seconds left. With `windowSecs` (at least 60) and a reset, the row gets [pace](/features/pace.md).
- `currency` formats `used`/`limit` or a numeric text as money; not allowed on a `percent` metric.
- `scale` (a positive, finite number) multiplies what a row shows: a `percent`, the `used` and `limit` amounts, or a text, which must then be numeric. The percentage of a used + limit metric comes from the numbers as sent, since 0.09 / 0.4 rounds differently from 9 / 40. It never applies to a reset. A figure keeps at most two decimals, so a result below 0.005 reads 0.
- Labels are 1 to 64 characters and unique. Prefs validate on focus-out and keep the last valid mapping.
- A pointer that does not resolve fails the fetch with a schema error; the last good figures stay, marked stale ([cache](/architecture/cache.md)).
- A used + limit metric keeps the raw `amount` (`used`, `limit`, `currency`) in the snapshot; the popup words it with a translated "%s of %s". A text row with a currency, a scale or decimals keeps the number and its currency too; a plain integer (an account number, a year) is shown as sent, ungrouped. Snapshot `CACHE_VERSION` is 6, bound to a fingerprint of the URL and of the key (the URL may carry a token, so it is never stored).
- The snapshot records a fingerprint of the mapping it was read under (`mappingKey()`), and a cache read under another mapping is rejected, fresh or stale, so figures in old units, from old pointers or under old labels are never shown. The fingerprint stays out of the cache target: the account is the same, so an edited mapping must not lift a 429 backoff. It also records a fingerprint of the request headers (`requestKey()`: the auth header and scheme and the extra headers in name order, never the key), checked the same way, so a reading fetched with other headers is never shown either. `custom-mapping`, `custom-url`, `custom-allow-http`, `custom-auth-header`, `custom-auth-scheme` and `custom-extra-headers` are in the vendor's `refetchOn`, so an edit is fetched at once, as is a changed key; extra headers kept in the keyring are compared by value, like every secret.[^mapping]
- The API key and the extra headers are secrets: kept in the keyring when there is one. The key and any header value that looks like a token (12 characters or more, with a digit) are redacted from the cache and results; shorter or wordy values (`2`, `application/json`) are not, as redaction replaces every match (see [secrets and the keyring](/architecture/secrets.md)).
- The values of the URL's query are redacted from errors too, as a 404 often quotes the path it was asked for: every value of 8 characters or more, whatever its name, and a part with no name, in each form a server may quote it: as written, as sent (GUri escapes what is not printable ASCII and decodes the escapes of plain characters), decoded, and with `+` as a space (`urlQuerySecrets()`). Only whole copies are replaced, and only in the endpoint's words, since a value may be an ordinary word that our own messages or a pointer use too. Not covered: a value the endpoint quotes in part, and a token in the path of the URL, which nothing tells from an ordinary segment. A token is safer in a header.
- An HTTP error shows the status and the message the endpoint gave, at most 300 characters on one line, never the rest of its body ([fetch pipeline](/architecture/fetch-pipeline.md)).
- A mapping or extra headers that fail validation when the config is read give an error with code `invalid-mapping`, with no stale fallback.
- The URL must be `https://` unless `custom-allow-http` is on (meant for a local service; any host is then accepted, as one on the local network is a fair use). The switch says that the key and the answer then travel unencrypted. Turned off with an `http://` URL saved, the card shows the refusal at once, and nothing is sent.
- While the URL has a query, the preferences say that it is stored as plain text and suggest a header (`urlHasQuery()`); it can still be saved.
- In the preferences the URL, the auth header and the auth scheme are saved by their apply button, and the URL only when `urlProblem()` accepts it. Each saved value is fetched at once with the key attached (`refetchOn`), so a row bound to every keystroke would send the key to each host spelled on the way (`api.example.co` before `api.example.com`).
