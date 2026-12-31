# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.21.0] - 2026-12-30

### Added

- **Desktop widget.** An optional card on the desktop, behind the windows, with
  the usage of every enabled provider, as tabs or as a list. The new
  *Desktop widget* page of the settings turns it on and picks the corner, the
  margins and the monitor. It follows the shell theme and is blurred by Blur my
  Shell. Since it is always visible, the plan, the Claude Code sessions and
  the text of errors show only with *Show details*. While it is on, every
  enabled provider is refreshed on the timer (upstream v1.56.0 and v1.58.0).

## [1.20.0] - 2026-12-25

### Added

- **Update from the extension itself.** The new version notification has an
  **Update** button that downloads the latest release from GitHub, checks its
  SHA256 and installs it, and a **What's new** button that opens the release
  page. The popup keeps both. Log out and back in to run the new version; the
  popup reminds you until then. *Install updates from the notification* in
  *Behavior* turns it off. Copies installed from a git checkout or by the
  system keep the plain link.

### Fixed

- **A token refresh keeps every field of the Claude login.** When the
  extension refreshed the Claude token, it dropped the fields it does not know
  from the login in `~/.claude/.credentials.json`, such as the account id.
  They now stay in place (upstream v1.63.0).

## [1.19.0] - 2026-12-22

### Added

- **Codex individual spending limit.** ChatGPT Business accounts with a
  spending cap of their own now see it in the popup, with the share used and
  when it resets, and on the panel when the plan has no 5h or weekly window.
  It raises the usage alert and draws a trend line like the other windows,
  and the new `{oai_spend_pct}` and `{oai_spend_reset}` tokens show it in any
  format (upstream v1.62.0).

### Fixed

- **No empty credit balance.** A Business account that reports credits with
  no balance no longer shows "balance:" with nothing after it (upstream
  v1.62.0).
- **A rate limit cut short still pauses the polling.** When a provider
  answered 429 and the connection dropped before the error body arrived, the
  failure was taken for a network error, so the extension kept polling instead
  of backing off (upstream v1.62.0).
- **A quota alert fires again in a new window.** When a window reset while
  usage sat just under the alert threshold, and the next reading crossed it
  without a reset time, no alert was shown (upstream v1.62.0).

## [1.18.0] - 2026-12-19

### Added

- **Logos in their brand color.** The Claude, DeepSeek and Mistral logos are
  drawn in the brand's own color on the panel and in the popup. Logos that are
  black or white by design keep the text color, and a provider status incident
  still colors the logo of its card (upstream v1.61.0).

### Fixed

- **No pace for a window that already reset.** A reading kept after its reset
  time, such as a stale card, showed "100% elapsed · 77pts under · on pace for
  23%" and a pace arrow. A window whose reset has passed now shows no pace; one
  at its limit still says "Limit reached" until a new reading (upstream
  v1.60.0).
- **A broken answer to a token refresh no longer asks you to sign in again.**
  When the Claude, Codex or Kimi token endpoint answered with something
  unusable, the card said "Token refresh failed: run `claude` to sign in again".
  It now shows what actually went wrong (upstream v1.60.0).

## [1.17.1] - 2026-12-16

### Fixed

- **Low notification thresholds notify again.** With the threshold at 7% or
  less, a window notified once and never again until it reset. It now notifies
  again after its usage falls to 0% (upstream, unreleased).
- **No repeat notification for a sliding window.** When a rolling window hovered
  just below and above the threshold, its moving reset could look like a new
  window and notify a second time (upstream, unreleased).
- **The custom provider follows edited headers.** Changing the auth header, the
  auth scheme or an extra header kept showing the reading fetched with the old
  ones until the cache aged out. It is now fetched again at once, like an edited
  URL or mapping (upstream, unreleased).
- **Turning on *Show provider status* checks the status pages at once,** instead
  of showing no incident until the next refresh.
- **A key changed while the extension starts is used** from the first refresh,
  and a *Refresh interval* changed at that moment no longer starts a refresh
  before the keys are read.
- **An incident is no longer shown again** when *Show provider status* is turned
  off and back on right after a refresh.
- **No more errors in the log** when the panel item is moved, or the extension
  is disabled, with the popup open.

## [1.17.0] - 2026-12-13

### Added

- **A new provider: Grok (xAI).** It shows the prepaid credit left on an xAI API
  team, in US dollars, not the SuperGrok plan. It needs a *management* key from
  console.x.ai, in the preferences or in `XAI_MANAGEMENT_KEY`; the API key that
  calls the models does not work. A key of a whole organization also needs the
  *Team ID*. Set a balance tank to see the credit as a consumption bar, and use
  `{grok_balance}` and `{grok_pct}` in the label. It is off until you add a key,
  and reading a balance was not tested against a live account.
- **Codex limits beside the main one.** When Codex reports extra named limits,
  the OpenAI card shows a row for each of their windows, with pace. A model you
  cannot use right now gets a red row that says when it is back, or that it is at
  capacity. In the label, use `{oai_extra_limits}` and `{oai_unavailable_models}`.
  These limits do not change the label color or send notifications. Not tested
  against a live account (upstream v1.11.0).
- **Kimi without an API key.** Switch Kimi on and it uses the login of the Kimi
  Code command line tool, renewing it when needed; an API key, when set, still
  wins. *Credentials path* points to a login kept elsewhere. Not tested against a
  live account.
- **A region for Kimi.** The new *Region* setting picks kimi.com (China) or
  kimi.ai (Global), for the login and for an API key.
- **More label placeholders.** Kimi's 5h and weekly windows gain the elapsed
  share and the pace (`{kimi_window_pace}`, `{kimi_weekly_pace}` and the matching
  `_elapsed` and `_pace_indicator`), and their counts (`{kimi_window_used}`,
  `{kimi_window_limit}`, `{kimi_window_remaining}` and the same for `weekly`).
  Claude gains `{scoped_model}`, `{scoped_pct}`, `{scoped_reset}` and the rest of
  that family, for the weekly limit of a single model.

### Changed

- **Fresh numbers when you come back.** After the computer wakes up or gets back
  online, providers with old numbers are refreshed within seconds instead of at
  the next scheduled refresh.
- **Kimi follows the region of Kimi Code.** It always used kimi.com. Now, if Kimi
  Code is installed for the global region, kimi.ai is used, even with an API key.
  If your key is from kimi.com, set *Region* to *China*.

### Fixed

- **Locking the screen no longer risks a logout.** Locking it at the exact moment
  the extension renewed a Claude or Codex login could lose the new login, and the
  command line tool then asked to sign in again. The renewal now gets
  up to 15 seconds to finish.

## [1.16.0] - 2026-12-12

### Added

- **A mascot.** A little robot whose mouth is a usage bar and whose mood follows
  your usage: happy, suspicious, angry, sparking from 90% and broken at 100%. It
  shows at the bottom of the popup and in the notifications. Turn on *Mascot
  instead of the logo* in *Panel* to have it on the top bar too.
- **A hint when no provider is on.** The popup used to be blank; it now says so
  and has a button to the preferences.
- **An About page** in the preferences, with the version and the project links.
- **A notification when a new version is out.** Besides the link in the popup,
  you now get one desktop notification per version; click it to open the
  release page. *Check for updates* in *Behavior* turns both off.

### Fixed

- **The popup looks right with Blur my Shell.** The card no longer has a second
  frame around it, and its text and the footer are readable over the blur.
- **The popup closes when you open the preferences** from it, instead of staying
  open over the window.
- **An outage no longer looks like a lost login.** When the Claude or Codex
  sign-in server was down, timed out or limited requests, and there was no
  recent usage to show, the card told you to sign in again. It now shows the
  HTTP error and tries again on the next refresh.

## [1.15.0] - 2026-12-12

### Added

- **See how many Claude Code sessions are working or waiting for you.** With
  *Show session context* on, the Sessions group of the Claude card starts with
  a line such as "2 working · 1 waiting for you". It is read again each time
  you open the popup, and only sessions that are still running count
  (upstream v1.34.0).
- **Scale the numbers of a custom provider.** A metric or text row of the
  mapping takes an optional `scale`, for an API that reports cents or a
  fraction: `1250` with `"scale": 0.01` and `"currency": "USD"` shows
  `$12.50`.

### Changed

- Editing the custom provider's mapping now fetches its usage again at once,
  instead of showing the reading made with the old mapping.

### Fixed

- **A redirect to an address with escaped characters now reaches the right
  page.** A provider or proxy that redirected to an address such as
  `/a%2Fb?x=1%262` was asked for `/a/b?x=1&2` instead. Redirects to another
  host, port or scheme are still never followed.

## [1.14.0] - 2026-12-08

### Added

- **Choose the currency of the DeepSeek balance.** A DeepSeek account can hold
  a USD and a CNY balance. A new *Balance currency* option on the DeepSeek
  page picks which one is shown; *Automatic*, the default, keeps showing USD,
  or CNY when the account has no USD balance. With a currency picked, an
  account that has no balance in it shows an error instead of the other
  currency, and nothing is converted. The balance is fetched again as soon as
  you change the option. With a balance tank, set its size in the currency
  shown (upstream v1.58.0).

### Changed

- A DeepSeek response with two balances in the same currency is now reported
  as an error instead of showing the first one.

## [1.13.0] - 2026-12-05

### Added

- **API keys are kept in your keyring.** Inline API keys, the OpenRouter
  management key and the custom provider's extra headers are now stored in the
  GNOME keyring (Secret Service) instead of plain text in dconf. Keys you
  already saved move there automatically the next time the extension starts.
  Without a keyring they stay in dconf as before, and the preferences show a
  warning next to each key stored as plain text.
- **A locked keyring never pops up a password prompt.** A provider whose key
  is in a locked keyring shows "Keyring is locked" in its card and comes back
  at the next poll after you unlock it. An API key environment variable still
  takes precedence over the keyring.

### Changed

- "Reset all settings" also removes the keys stored in the keyring.
- Downgrading to an earlier version after this update finds the moved keys
  gone from dconf; enter them again in that version.

## [1.12.1] - 2026-12-04

### Fixed

- **A provider that answered "too many requests" (HTTP 429) no longer stops
  updating until you log out.** The request never finished, so that provider
  kept its last reading and was not fetched again until GNOME Shell restarted.
  Now the 429 is handled as intended: the last reading is shown as stale and
  the provider is asked again after a 5 minute pause.
- **Replacing an API key no longer shows the old key's usage.** For Z.AI,
  OpenRouter, DeepSeek, Kimi, Ollama Cloud and the custom provider, a new key
  is fetched at once instead of showing the old key's reading for up to a
  minute, and if the new key fails you see its error instead of the old
  reading marked stale. A failure with the same key still keeps its last good
  reading. Readings cached before this update are fetched again once.
- **A new API key no longer waits out the old key's rate limit.** The 5 minute
  pause after a 429 now applies only to the key that got it, for every API-key
  provider.
- **OpenRouter forgets the recent models when the management key changes.**
  Changing or removing the management key no longer shows the models used by
  the previous one.
- **Signing in to another Claude or ChatGPT account no longer shows the
  previous account's usage.** After a new `claude` or `codex login`, the usage
  is fetched for the new account at once, its errors are shown instead of the
  old account's reading, and it does not wait out the old account's rate
  limit. A token refresh on the same account keeps the cached reading. For
  Claude, two organizations of one account count as two accounts. Readings
  cached before this update are fetched again once.

## [1.12.0] - 2026-12-02

### Added

- **Three new providers: Moonshot, MiniMax and Mistral.** Moonshot shows the
  balance of a Moonshot API account, in USD (global) or CNY (China). MiniMax
  shows the Token Plan usage window and weekly window, with pace, plus the
  video pool when the plan has one, on the global or China instance. Mistral
  shows the monthly API and Vibe Code budgets; its key needs permission to
  read billing usage, and the card says so when it is missing. All three are
  off until you add an API key, and none was tested against a live account.
- **Balance tank for DeepSeek and Moonshot.** Tell the extension how much you
  put in, and the balance becomes a consumption bar with a percentage
  (`{ds_pct}`, `{mns_pct}`, and `{session_pct}`) whose color follows how much
  is spent. Set it to 0 to keep the plain balance.
- **A warning before a weekly quota goes to waste.** Once per week, when a
  weekly window is projected to reset with at least half of it unused and the
  reset is less than a day away, you get a notification. Both limits can be
  changed in Behavior, and the warning can be turned off. It needs
  notifications on.
- **Providers with a key already set turn on by themselves.** The first time
  the extension sees an API-key provider whose key is in its environment
  variable or in the preferences, it turns that provider on. It does this
  once per provider: turn one off and it stays off, and a provider you had
  already turned off before this version is left alone.

### Fixed

- **A status-page incident declared with no impact no longer marks Claude or
  Codex as degraded.** It still does when the page flags one of the
  provider's components.

## [1.11.0] - 2026-11-28

### Added

- **Italian, Japanese, Russian and Simplified Chinese translations.** The
  panel, the popup, the notifications and the preferences follow the session
  language in these four as well. The translations are generated by AI and
  were not reviewed by native speakers: if something reads wrong, please
  [open an issue](https://github.com/wilfison/ai-usagebar/issues).

## [1.10.2] - 2026-11-28

### Fixed

- **The extension loads on GNOME 51 again.** GNOME Shell 51 removed a layout
  property the popup cards still used, so the extension failed to start with
  "No property vertical on StBoxLayout". The cards now set their direction in
  a way that works on every supported version, 47 to 51
  ([#7](https://github.com/wilfison/ai-usagebar/issues/7)).

## [1.10.1] - 2026-11-28

### Fixed

- **Claude sessions keep their context reading after a usage-limit notice.**
  Claude Code writes its own notices (a usage limit, an API error) into the
  transcript as responses from the model `<synthetic>`, with no token usage.
  The context monitor took them as the latest response, so a session that
  had just hit its limit showed 0 tokens. They are now skipped, and the
  session keeps its last reading and model (upstream v1.55.2).
- **The usage trend line starts over when a window really ends.** A line
  now follows the reset of its last reading: a reset that moves by more than
  90 minutes either way, or that disappears or comes back, starts a new
  line. Before, only a reset moved later did, so a window that ended with no
  reset could add its 0% reading to the old line (upstream v1.55.1).

## [1.10.0] - 2026-11-25

### Added

- **Projected usage at the reset.** Once a tenth of a usage window has
  passed, its footnote also says where the current pace leads, for example
  "42% elapsed · 3pts ahead · on pace for 79%" (capped at 999%). Until now
  the projection only showed up as the "~N% over pace" warning
  ([#6](https://github.com/wilfison/ai-usagebar/pull/6), upstream v1.54.0).
- **Usage trend line.** Each usage window in the popup draws its recent
  readings as a small line beside the footnote, once it has three of them.
  Every fresh fetch keeps one sample per window in the provider's cache
  (`.trend`; at most 20 per window, none older than 8 days), so the line is
  still there after a shell restart. A reset that moves only slightly
  between fetches keeps the same line; a new window starts a new one. Turn it
  off with *Show usage trend* under *Popup*, which also stops writing the
  samples ([#6](https://github.com/wilfison/ai-usagebar/pull/6), upstream
  v1.54.0).

## [1.9.0] - 2026-11-22

### Added

- **Provider status from the official status page.** While
  `status.claude.com` or `status.openai.com` flags Claude Code, the Claude API,
  Codex or the OpenAI login, the provider's name in the popup takes the page's
  colour (yellow degraded, orange partial outage, red major outage, blue
  maintenance) with a `▲`, and its card opens with the incident title. Trouble
  in a neighbouring product on the same page does not mark it. The status
  request is unauthenticated, runs beside the usage fetch with its own
  4-second timeout and is cached for 5 minutes; a page that does not answer
  is not asked again for 5 minutes and shows no mark meanwhile. Turn it off
  with *Show provider status* under *Behavior* (upstream v1.53.0).

### Fixed

- **Codex: a retired refresh token no longer freezes the reading.** When the
  token endpoint rejected the stored refresh token (for example "Token
  reused" or "Refresh token expired"), the fetch stopped before reading usage
  and kept showing the last cached figure, though the access token could
  still have minutes left. It now goes on with the current access token and
  shows the live reading, or that request's own error, as Claude already does.
  A rate limit or an outage on the token endpoint still stops the fetch
  (upstream v1.53.0).

## [1.8.2] - 2026-11-17

### Fixed

- **Claude: a retired refresh token no longer freezes the weekly reading.**
  When the token endpoint rejected the stored refresh token (for example
  "Refresh token expired"), the fetch stopped before reading usage and kept
  showing the last cached figure. It now goes on with the current access token
  and shows the live reading, or that request's own error. A rate limit or an
  outage on the token endpoint still stops the fetch (upstream v1.52.2).

## [1.8.1] - 2026-11-16

### Fixed

- **Stuck refresh tooltip.** Clicking a vendor's refresh button and closing
  the popup before the fetch finished could leave its tooltip ("Refresh now",
  last update time) floating on the desktop. It now hides with the popup.

## [1.8.0] - 2026-11-15

The popup layout follows the upstream Linux Mint tray.

### Added

- **Refresh one vendor.** Each popup section header has its own refresh
  button; its tooltip shows when that vendor was last updated.
- **Pace alert beside the title.** A window running hot says so on its title
  line ("Limit in 1h 04m", "~20% over pace", "Limit reached"), in the pace
  color.
- **Context windows are checked before saving.** In the context tracker
  preferences, an entry the per-model window list cannot read is named and its
  row stays marked in error until fixed. It used to be saved as typed and
  silently dropped, turning percentages into raw token counts.

### Changed

- **Popup sections redesigned.** The header shows the vendor name with the
  plan beside it, and the section body is one rounded card. A usage window is
  now its title, the bar, "40% used" against the reset time, then the elapsed
  line ("42% elapsed · 3pts ahead"), which stays visible even when a pace
  alert shows. The per-row icons and the pace arrow beside the percentage are
  gone from the popup; the arrow remains on the panel.
- **Popup footer.** The last update time sits on the left, with *Refresh all*
  and *Preferences* on the right. *Refresh now* moved to each section header,
  and the per-section "Updated" line shows only after a failed refresh.
- **Fixed popup width** (450px), so expanding a section with little content no
  longer shrinks the popup.
- **Smoother shell under polling.** Cache and credential writes no longer
  block the shell's main loop, and a burst of settings changes (such as a
  reset) is applied once instead of once per key.

### Removed

- The unused `openai-admin-key-env` setting. Nothing ever read it; a value saved
  by an earlier release is ignored.

### Fixed

- **Red text was hard to read on a dark shell theme.** Severity colors used as
  text in the popup are brightened until legible there; bars, the panel label
  and light themes keep the configured colors.
- **Expired Anthropic login gave no next step.** A rejected token now shows the
  command to run to log in again.
- **Untranslated popup text.** The OAuth error messages, the note shown in place
  of a response that quoted the API key, Anthropic's extra usage amount and the
  custom provider's "12 of 100" line now follow the shell language.
- **Moving the panel button cleared notifications.** Changing the panel
  position no longer removes delivered usage notifications from the tray or
  drops in-flight requests.
- **A cancelled context scan was reported as an error.** It no longer shows
  "cannot read" for the sessions directory.
- **Leftover poll timer.** When the shell destroyed the panel button itself,
  its poll timer and settings handler stayed alive; they are now released.
- **User-Agent.** Requests send `ai-usagebar/<version>` instead of a fixed
  `ai-usagebar/0.1`.

### Security

- **OAuth tokens kept out of errors and the cache.** Anthropic and OpenAI error
  messages that echoed the bearer token are now redacted before they reach the
  popup or the cached `.last_error`, including tokens rotated by a refresh.

## [1.7.0] - 2026-11-14

### Added

- **Several vendors on the panel.** *Panel* → *Vendors on the panel* pins
  vendors side by side, each with its own logo (or short code), label and
  severity color, all from the same bar format, in the fixed vendor order. A
  loading segment reads `…` and a failing one `⚠` without touching the others.
  Clicking a segment (or the gap or edge nearest to it) opens the popup on that
  vendor; `Super+U`, or Enter on the focused button, opens it on the last one.
  A vendor-specific placeholder such as `{or_balance}` stays literal in the
  other vendors' segments, so a shared format works best with the common ones
  (`{session_pct}`, `{session_reset}`, `{plan}`). The idea comes from the
  upstream GNOME extension, but it stays one panel button with one popup and
  one poll timer.

### Changed

- **Every pinned vendor is polled and notifies.** The poll tick fetches the
  pinned vendors and the active one in parallel, each on its own, so a slow
  vendor no longer holds the others back. Usage notifications now fire for
  every pinned vendor, not only the active one.
- **Scrolling does nothing while a pinned vendor is enabled.** With none pinned
  the panel behaves as before: one vendor, cycled by scrolling.
- The *Primary vendor* preference now describes its role with pinned vendors:
  shown on the panel when none is pinned, and opened first in the popup.

## [1.6.0] - 2026-11-10

Ported from the upstream widget, v1.31.0 to v1.50.0.

### Added

- **Claude: cloud session credits and usage credits.** The credit Claude
  Code's cloud sessions draw from shows as a gauge (remaining, share spent,
  expiry, locked), and a prepaid usage-credit balance as a block with its
  auto-reload state. A balance the response does not report is never shown as
  `$0`.
- **Claude: extra usage switched off by Anthropic stays visible** with the
  reason (out of credits, monthly limit reached, currently unavailable).
- **OpenRouter: recent models.** With an optional management key
  (`OPENROUTER_MANAGEMENT_API_KEY`, or the new *Recent models* rows in
  preferences) the popup lists the two most recently used models with their
  spend and requests. That key is sent only to the activity endpoint.
- **Pace arrows** under *Panel* end the label with the session pace arrow,
  without editing the bar format.
- **Custom provider: `currency`** on a metric or a numeric text formats it as
  money.
- **Codex** names a window the response left out ("Codex 5h: not reported")
  and says "None available" when the account has no banked resets.
- Kimi and Ollama Cloud now give `{session_pace}` and `{weekly_pace}`.

### Changed

- **Claude plans read Ultra and Max**, Anthropic's names since October 2026
  (formerly Max 20x and Max 5x).
- **Ollama Cloud reads `/api/balance`.** `/api/usage` now returns request
  history instead of quota. Windows get real resets, a countdown and pace; a
  credits plan shows its monthly included credits and purchased credits.
- **Codex credits are a count, not dollars**: `62,500` instead of
  `$62500.00`.
- Early in a long window, a burst of use with at least half of the window
  left now reads as over pace instead of a run-out alarm.

### Removed

- **Ollama Cloud**: the per-model *Breakdown* and the *Cost* rows; the balance
  route has no such data.
- **Codex**: the estimated local and cloud message lines in the popup.

### Fixed

- The Claude usage request presents a current `claude-cli` version; Anthropic
  refuses older ones.
- A verified Claude Ultra account no longer shows an empty `0% · -` session:
  it has no five-hour limit.
- A signed-out Claude or Codex credentials file asks you to log in instead of
  showing a rate limit, and no longer arms the five-minute backoff. Codex no
  longer sends an empty refresh token.
- Kimi no longer invents a `5h 0%` window for accounts without one.

### Security

- An API key that a provider quotes back in its answer is removed before it
  reaches the cache or the popup.

### Bar format changes

- `{oai_credit_balance}` is the bare count, without `$`.
- `{oll_cost}` is always `-`.
- On a verified Ultra account and on a Kimi account without a 5h window, the
  `{session_*}` tokens are empty, so the default format reads `% · `; pick a
  weekly token in *Bar format* instead.

## [1.5.0] - 2026-10-02

### Added

- **Update check.** Once a day the extension asks GitHub for the latest
  release; when it is newer than the installed version, a link to it appears at
  the bottom of the popup. **Check for updates** under *Behavior* turns it off.

### Changed

- **Preferences** use a sidebar instead of the bottom tabs, which truncated
  their labels: **General** (Panel, Popup, Display, Behavior) and one entry per
  vendor. The sidebar collapses on a narrow window.
- The **pace** colouring is more tolerant: the bar past the marker stays plain
  while usage is roughly on pace, turns orange when the window is projected
  over 110% at its reset and red when it would run out before it.
- A paced window's footnote follows that verdict: "42% elapsed · 3pts ahead"
  when calm, "~20% over pace" when over, and "Limit in 1h 04m" when critical.
- **Show pace marker** in preferences now explains what the marker is.
- With the label in the center area, the popup opens centered on it.
- The no-value marker in the panel and the popup is now `-`.

### Removed

- GNOME Shell 45 and 46 are no longer listed as supported: the preferences
  window needs a newer libadwaita than those releases ship.

### Fixed

- A usage notification no longer repeats when a window's reset time only
  drifts between fetches; the reset has to move more than 90 minutes later to
  count as a new window.

## [1.4.0] - 2026-09-30

### Added

- A **keyboard shortcut** opens or closes the popup, `Super+U` by default;
  change or disable it under **Popup** in preferences.

### Fixed

- A long banked-reset title no longer stretches the popup: each reset shows
  its title over the expiry, the popup is capped at 440 px wide, and text rows
  wrap instead.

## [1.3.0] - 2026-09-30

### Added

- **Ollama Cloud** joins as the seventh vendor: session, weekly or monthly
  usage, the five most-used models of each window as a breakdown, and the
  reported cost, with an API key and an optional plan name in preferences.
- A **custom provider** turns any HTTPS endpoint that answers a GET with JSON
  into a vendor, with metrics and texts mapped by JSON Pointer, an optional key
  in a header of your choice, extra headers, and its own name and panel badge.
- **Banked resets**: Claude launch resets and Codex reset credits are listed
  in the popup, soonest to expire first, with `{resets}`,
  `{resets_available}`, `{oai_resets}` and `{oai_resets_available}`.
- An opt-in **context monitor** lists recent Claude Code sessions under the
  Claude section with how much of the context window each one used.
- **Vendor logos** in the panel badge, the popup headers and the preferences
  pages, recoloured for light and dark themes; **Show vendor logos** turns them
  off.
- **Panel position** in preferences: the area (left, center, right) and the
  position within it, applied immediately.
- A **pace footnote** under each paced window ("42% elapsed · 3pts ahead"),
  "Estimating…" at the start of a window and "Limit reached" at the cap.
- Reset countdowns also show the wall-clock time the window reopens.
- `{session_elapsed}`/`{weekly_elapsed}` for every vendor, `{session_pace}`/
  `{weekly_pace}` for OpenAI and Z.AI, the `{zai_*_elapsed|pace}` family,
  `{kimi_monthly_*}`, `{oll_*}` and `{custom_*}` placeholders; the README now
  lists every placeholder.
- Kimi accounts that report only the newer `usages` shape (a monthly pool) are
  read, and the plan shows Kimi's own tier name.
- Z.AI's `CREDIT_LIMIT` buckets are read.

### Changed

- `shell-version` now declares **GNOME Shell 45–51**. The extension is
  developed and tested on 50 only; on the other versions it is untested, so
  please report anything that breaks.
- The indicator now sits **right of the clock** by default instead of beside
  the system menu; the previous place is **Right** in the new Panel position
  preference.
- **Notifications** fire once per usage window when it reaches the threshold
  (now 97% by default, 1–100), as critical at 100%, and re-arm only after usage
  drops 7 points below it or the window resets. A banked reset credit is
  announced 48 hours before it expires. Only a fresh fetch notifies.
- The cache keeps only the figures the popup shows, never a raw response; a
  cache older than 7 days is no longer shown, and the original error is shown
  instead of stale history.
- After an HTTP 429 a vendor makes no request for 5 minutes, and the popup
  says when the next attempt is.
- Redirects are followed only within the same scheme, host and port.
- Switching vendors while a fetch is slow no longer waits for it or paints its
  late result.
- Money is formatted by one shared formatter that honours the currency; a
  negative OpenRouter balance is critical.
- Claude extra usage without a monthly cap shows the spend with no bar instead
  of a $0.00 limit, in the account's currency.

### Fixed

- Codex windows are classified by their length, so a weekly window sent alone
  is no longer shown as the 5-hour one, and a missing window is no longer 0%.
- A Codex token refresh that returns no new ID token no longer refreshes again
  on every poll.
- Failing to save a rotated refresh token (Claude, Codex) is reported instead
  of silently logging the user out on the next run.
- Z.AI buckets are classified by unit, and a failure answer inside an HTTP 200
  is neither cached nor shown as usage.
- A corrupt DeepSeek cache is refetched instead of reading as a zero balance.
- The pace marker is no longer drawn on a window at its cap, and no pace verdict
  is shown in the first minutes of a window.

### Security

- A 401/403 response body is never stored or shown, since it can echo a
  credential; other error bodies and all vendor text are stripped of control
  and bidi characters before display.
- The Codex account's email and ids no longer reach the on-disk cache.

## [1.2.1] - 2026-07-17

### Added

- Kimi joins as the sixth supported vendor, with its own preferences page,
  weekly and 5-hour rolling-window usage, and an API-key setting (disabled by
  default).
- The Anthropic popup now shows model-scoped weekly windows (for example a
  Fable weekly cap) as their own usage rows, each with a bar, pace marker, and
  reset countdown. Accounts without scoped limits look exactly as before.
- Popup usage bars fill the portion that overshoots the pace marker in the pace
  colour, so a glance shows when usage is running ahead of the expected pace.

### Changed

- A model-scoped weekly window nearing or hitting its cap now escalates the
  panel colour and can trigger the usage notification, instead of only the
  overall weekly limit counting.

### Fixed

- Anthropic usage requests now send the Claude Code User-Agent and
  Content-Type, avoiding the 429 rate-limit responses the endpoint returned
  without them.
- Popup usage bars now size their fill from the allocated width, fixing bars
  that rendered far shorter than the real percentage (for example 23% showing
  as roughly 6% of the track).

## [1.2.0] - 2026-06-10

### Changed

- Vendor brand logos in the panel label, the multi-vendor popup, and the
  preferences window are replaced with a generic mark and bold text badges
  (CLD/GPT/ZAI/OPR/DSK). Providers are still identified by name. This satisfies
  the extensions.gnome.org review policy on bundling trademarked logos.
- Credential and cache files on the polling path are now read asynchronously, so
  refreshing usage no longer blocks the GNOME Shell main loop.

### Fixed

- The "show pace marker" preference now takes effect: it draws a thin marker at
  the fraction of the usage window that has elapsed. Previously the toggle did
  nothing.
- The panel and popup mark now ships as a symbolic icon and recolors with the
  theme, so it is no longer invisible in dark mode.

## [1.1.0] - 2026-06-08

### Added

- Desktop notification when a vendor's peak usage crosses a configurable
  threshold (default 90%). Opt-out, enabled by default, with an enable toggle
  and threshold control in preferences.
- The threshold notification plays the standard system notification sound
  alongside the desktop banner.

### Changed

- Notifications are now debounced per vendor: a banner fires only when the peak
  percentage changes and at least 30 minutes have passed since the last alert
  for that vendor, so a steady usage level no longer re-pings every poll. A
  fresh usage window still re-arms alerting immediately.
- An expanded vendor section in the popup now blends with the popup background
  instead of showing the default inset fill and shadow.

## [1.0.1] - 2026-06-07

### Added

- Vendor brand logos in the panel label, the multi-vendor popup, and the
  preferences window.

## [1.0.0] - 2026-06-07

### Added

- Top-panel indicator showing AI plan usage for five vendors: Anthropic,
  OpenAI, Z.AI/GLM, OpenRouter, and DeepSeek.
- Per-vendor usage fetch with OAuth token refresh and on-disk caching, falling
  back to stale cache on network failure.
- Scroll-to-cycle on the panel button to switch the active vendor among the
  enabled ones.
- Collapsible multi-vendor popup with a per-vendor boxed-list section and a
  "Refresh all" action.
- Preferences window for credentials, enabled vendors, primary vendor, refresh
  interval, bar format, and severity colors.
- Internationalization (gettext) with pt_BR, es, fr, and de catalogs.
