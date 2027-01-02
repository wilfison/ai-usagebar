---
type: Contract
title: Fetch pipeline
description: runFetch() is the shared fetch state machine; every vendor resolves to a FetchResult and never throws.
tags: [cache, errors, polling]
generated:
  by: claude/opus-5-6
  at: 2027-01-01T20:15:49Z
sources:
  - id: fetch-common
    title: lib/vendors/fetch-common.js
    resource: lib/vendors/fetch-common.js
  - id: fetch-error
    title: lib/fetch-error.js
    resource: lib/fetch-error.js
  - id: redact
    title: lib/vendors/redact.js
    resource: lib/vendors/redact.js
  - id: oauth-authorize
    title: lib/vendors/oauth-authorize.js
    resource: lib/vendors/oauth-authorize.js
  - id: fetch-guard
    title: lib/fetch-guard.js
    resource: lib/fetch-guard.js
  - id: vendor-poller
    title: lib/vendor-poller.js
    resource: lib/vendor-poller.js
---

# Overview

Each vendor's `fetchSnapshot` is a call to `runFetch(deps, options)`.[^fetch-common] `deps` is what the adapter handed the fetch and gives the cache, `now` and `cacheTtlMs`; the options name the `target`, the parser's `codec` (which reads and writes the cache for that target, unless `parseCached` / `toCache` are given: a vendor that re-applies a pref to a cached snapshot, or OpenRouter's second target), the request and the parser. Before it, the adapter and `main.js` stop early on missing credentials (`apiKeyFetch` / `guardedFetch`, the OAuth credential read) or, for the custom provider, an invalid URL or mapping. Then `runFetch()` steps, in order:

1. **Fresh cache**: a payload under 60 s old is returned without HTTP (a corrupt one falls through).
2. **Backoff**: inside a 429 window no request is made ([snapshot cache](/architecture/cache.md)).
3. **`authorize`** hook: the OAuth refresh (`authorizeOAuth()` in `oauth-authorize.js`,[^oauth-authorize] shared by the OAuth logins (Anthropic, OpenAI, and Kimi without an API key, which wraps it in the [CLI's lock](/vendors/kimi.md)): an empty refresh token is never sent, a blank access token stops with a login hint; with `retiredRefreshContinues`, set by all of them, a token-endpoint 4xx other than 408 and 429 clears `.last_error` and goes on with the current access token), settled by `settleRefresh()`, where only such a 4xx is a lost login (`token-refresh-failed`), any other status is a plain `http` failure, and a 2xx that cannot be used (no `access_token`, not JSON) is a `failed` error carrying its own message, with no login hint; a refusal returns stale-or-error (a refresh nobody answered is a `network` error, as in the next step).
4. **Request**, with the optional `extra` beside it: a transport error (network down, unknown host, TLS, timeout) returns stale-or-error with code `network`, carried by the result alone: `.last_error` keeps the last answer's failure, as the next poll may connect. A cancelled request is no failure and returns stale-or-`loading`; an answer over the [size limit](/architecture/http.md) is recorded as a `failed` error and falls back to the cache.
5. **Non-2xx**: records the HTTP error in `.last_error` (a 429 also arms the backoff), returns stale-or-error with the vendor's `errorExtras`.
6. **Parse** (before any cache write): a parse error records a `failed` error.
7. **`enrich`** hook, then **write** the projected snapshot.

`extra` is a detail that never fails (Kimi `/me`, the Mistral subscription, OpenRouter `/activity`, all through `optionalRequest()`); it runs only when the request does, and its value is the second argument of `parse` and `enrich`, so no vendor carries it from `request` in a variable. Other hooks: `errorExtras`, `classifyStatus` (Mistral records its 403 as `billing-permission`, so a stale fallback after it reads that code back), and `keepErrorBody: false` (Kimi, MiniMax, Mistral, Moonshot and Grok, whose upstream or proxy bodies may carry credentials), which leaves nothing of an HTTP error's body. "Stale-or-X" means the cached payload if usable (`staleResult`), else X. HTTP timeout is 10 s. Each fetch is also serialized per cache directory (`withMutex`): the poller already keeps one fetch per vendor, but a panel move rebuilds the indicator while the old one's fetch may still run, and only this module-level lock spans both; every vendor's `fetchSnapshot` is built by `vendorFetch()`, which adds the mutex and the redaction below. GETs go through `httpGet()`, or `bearerGet()` for the usual `Authorization: Bearer` plus `Accept: application/json` pair, and the optional side requests (Kimi `/me`, OpenAI reset credits, OpenRouter `/activity`) through `optionalRequest()`, whose failure never costs the fetch. Redaction has one entry, `vendorFetch()`:[^redact] it wraps the cache so no `.last_error` write carries a secret and removes them from the result, reading a live `deps.secrets` list. The API-key vendors name their keys up front; the OAuth vendors push the tokens read from their credentials file, and any a refresh rotates in, onto `deps.secrets`. The custom provider also names values that are removed only where quoted whole and only from the provider's words, the ones of its URL's query.

# FetchResult

An implicit discriminated union (there is no types module):

| Shape | Meaning |
| --- | --- |
| `{ok:true, snapshot, stale, lastError, cacheAgeMs, fromNetwork?}` | Data; `stale` when served from cache after a failure; `fromNetwork: true` only when this fetch asked the vendor, which is what sends a notification and samples the trend (an age of 0 also fits a cache written this instant). The card adds `aged`, which also covers a good result nobody renewed ([old readings](/architecture/panel-and-popup.md)) |
| `{ok:false, kind:'loading'}` | No result yet, or a cancelled fetch with no usable cache |
| `{ok:false, kind:'error', ...FetchError}` | Failure; vendor `errorExtras` (e.g. `plan`) may ride along |

A failure has one shape, `FetchError` `{code, status?, message?, detail?, loginCommand?, retryInMs?, envName?, credsPath?}` in `lib/fetch-error.js` (with `loading()`),[^fetch-error] used both by an error result and by the `lastError` of a stale one (and stored as JSON in `.last_error`). `code` is always symbolic: `http` (any other status), `failed` (no HTTP status: a parse error, a token that could not be saved), `rate-limited` (carries `retryInMs`), `auth-rejected` (a 401/403, never with its body), `invalid-mapping`, `no-access-token`, `token-refresh-failed`, `keyring-locked`, `network` (nobody answered; its `detail` is the system's reason, which can name the host) or one of the three missing credentials below; a vendor may add its own (any lowercase kebab-case word, `isCode()`), as Mistral's `billing-permission`, and words it in its adapter's `errorTexts`. `status` is the HTTP status when there was one. `message` is always our text and `detail` the provider's, apart until `errorText()` joins them, so a redaction never costs the status and the journal gets our text alone. What an HTTP error's body leaves is decided by `errorMessageOf()`: the first non-empty string among `error_description`, `error.message`, `message`, `msg`, `detail` and `error` of a JSON object (a string `error` beside a message is a code or the status phrase), or a plain text body, on one line. Markup, an array, JSON cut short or malformed, an object with none of those fields and a message that itself holds a page or JSON leave nothing, since the rest of a body can name the account or be a proxy's page. A failure inside a 2xx (Z.AI's `msg`) takes the same way: its `SchemaError` carries the provider's text as `detail`, through `reasonOf()`. The redaction caps a `detail` at 300 characters once the secrets are out (`capDetail()`), as a secret the cap cut short would not be found. `parseFetchError()` also reduces the whole body an older release stored as the `message` of an `http` error. The OAuth vendors name a `loginCommand`, which only an error about the login gets, so a rejected token, a failed refresh, a signed-out file or one missing or unreadable (`loginError()` in `lib/oauth/creds-file.js`) says which command signs in again. A missing credential stops the fetch before any request, with a code the popup words in the user's language:

| Code | When | Carries |
| --- | --- | --- |
| `no-api-key` | `resolveApiKey()` found neither the variable nor a key; Kimi also has no Kimi Code login, and words it itself (`lib/vendors/kimi/errors.js`) | `envName`, when one is set; for Kimi the `loginCommand` and `credsPath` too |
| `not-logged-in` | the login file is not there | `credsPath`, `loginCommand` |
| `credentials-unreadable` | the login file cannot be read, is not JSON or has no tokens | `credsPath`, `loginCommand`, and the reason as `detail` |

`envName` and `credsPath` live in memory only, never in `.last_error`. An `envName` that is no variable name is left out, as an older version took any text there, a pasted key included. `errorResult()` keeps the `code` of a thrown error when `isCode()` accepts it. Each of those commands is in `LoginCommand`, and `parseFetchError()` drops any other one: the row of such an error also has `copyText`, and the popup (not the desktop widget) puts a button beside it that copies the command (`ui/copyButton.js`). `main.js` has no translator, so the code becomes text later, through one table per use in `lib/vendors/error-text.js`: `errorText()` (the indicator calls it as `adapter.errorText()`) for an error result and `httpErrorRow()` for the row under a stale card (none for `failed`); a vendor's own `errorTexts` come first in both. A network failure shows "Could not reach the server" with the system's reason, as the card's message or as the row under a stale one; the journal and the desktop widget get it without the reason. The journal gets `message`, in English; the desktop widget shows no error that may hold a path.

# One fetch per vendor

`lib/fetch-guard.js` gives each vendor one slot: one fetch in flight, requests made meanwhile coalesced into one rerun.[^fetch-guard] `VendorPoller` in `lib/vendor-poller.js` owns those slots for the indicator, with each vendor's last result and real fetch instant; the fetch and what a result triggers are injected, so it is unit-tested.[^vendor-poller] The rerun is dropped if the vendor left the poll set and "Refresh all" did not ask for it. How results reach the screen is in [panel and popup](/architecture/panel-and-popup.md).
