---
type: Contract
title: Label placeholders
description: The {token} placeholders that fill the panel label (bar-format) and the extra popup rows (tooltip-format), shared and per vendor.
tags: [pure-modules]
generated:
  by: claude/fable-5-2
  at: 2026-12-13T02:06:23Z
sources:
  - id: format
    title: lib/format.js
    resource: lib/format.js
  - id: placeholder-common
    title: lib/vendors/placeholder-common.js
    resource: lib/vendors/placeholder-common.js
  - id: prefs-panel
    title: prefs/panel.js
    resource: prefs/panel.js
  - id: prefs-popup
    title: prefs/popup.js
    resource: prefs/popup.js
  - id: openrouter
    title: lib/vendors/openrouter/parser.js
    resource: lib/vendors/openrouter/parser.js
  - id: deepseek
    title: lib/vendors/deepseek/parser.js
    resource: lib/vendors/deepseek/parser.js
  - id: ollama
    title: lib/vendors/ollama/parser.js
    resource: lib/vendors/ollama/parser.js
---

# Where they apply

Two settings take `{token}` placeholders, both under *General* in preferences:[^prefs-panel][^prefs-popup]

- **Bar format** under *Panel* (`bar-format`, default `{session_pct}% · {session_reset}`). Each pinned vendor fills its own segment.

The format is read in parts separated by ` · `, the separator of the default one. A part with placeholders that all come out empty or `-` is left out with its separator, so a vendor with no reset shows `40%` and not `40% · -`. With no part left the label is `-`. A part with no placeholder always stays, and a format with another separator is filled as typed.

With any format a vendor at critical severity (90% or more in the window nearest to its limit, or a low balance) ends in ` !`, so the state does not depend on the colour alone. The order is the format, the pace arrow, ` !`, then ` ⏸` for an old reading.[^format] The popup format follows neither rule.

The format decides the text of a segment only. Its colour is the vendor's severity, taken from the window nearest to its limit whatever the text shows, so with the default format and the weekly window used up the panel reads the session's `12% · 2h 29m` in red. This is by design: the text stays the figure that moves during a working session, and the colour warns of a limit the text does not show, which the popup then names. A format with `{weekly_pct}` or another window's tokens shows that window instead.
- **Popup format** under *Popup* (`tooltip-format`, extra popup rows, empty by default). One row per line.

Each vendor's adapter fills a map of values; `substitute()` swaps every `{token}` it knows. An unknown token is left as typed. A window the vendor did not report reads one of two ways, chosen per vendor (`Missing` in `lib/vendors/placeholder-common.js`, which every caller must name): blank (empty strings) in OpenAI, Kimi, Ollama Cloud, MiniMax's own tokens and Anthropic's session on a plan without one; zero (`0`, `-`, `0`, no pace) in Z.AI, MiniMax's shared `session_*` / `weekly_*`, Anthropic's other windows, and the shared keys of the windowless vendors (DeepSeek, Moonshot, Grok, OpenRouter, Mistral without an API budget). The custom provider maps its first two metrics to the shared keys, and one its mapping lacks reads blank.[^placeholder-common] With **Pace arrows** on, the session arrow is appended to the label, unless the format already places a pace token.[^format]

# Shared tokens

Every vendor provides:

| Token | Value |
| --- | --- |
| `{icon}`, `{vendor_short}` | The vendor's icon glyph and short code |
| `{plan}` | Plan name |
| `{session_pct}`, `{weekly_pct}` | Percentage used |
| `{session_reset}`, `{weekly_reset}` | Countdown to the reset, like `4h 05m` |
| `{session_elapsed}`, `{weekly_elapsed}` | Share of the window already passed |
| `{session_pace}`, `{weekly_pace}` | `↑` ahead of pace, `→` on track, `↓` under (only vendors with a reset time) |

OpenRouter, DeepSeek, Moonshot and Grok have no usage windows. There `{session_pct}` / `{weekly_pct}` hold the consumed share (OpenRouter) or `0` (DeepSeek, Moonshot and Grok; `{session_pct}` is the consumed share once a [balance tank](/vendors/deepseek.md) is set), the `*_reset` tokens are `-` and the `*_elapsed` ones `0`.[^openrouter][^deepseek] See [pace](/features/pace.md) for what the arrows mean.

# Vendor tokens

| Vendor | Its own tokens |
| --- | --- |
| Anthropic | `{sonnet_pct}`, `{sonnet_reset}`, `{sonnet_elapsed}`, `{sonnet_pace}`; `{scoped_model}` and the same four as `{scoped_*}`, for the first model-scoped weekly window (`Fable`; without one the name is empty and the rest read as zero); for each of `session`, `weekly`, `sonnet`, `scoped`: `_pace_indicator`, `_pace_pct`, `_pace_pts`, `_pace_delta`, `_pace_abs_delta`; `{extra_spent}`, `{extra_limit}`, `{extra_pct}`; `{resets_available}` (banked resets), `{resets}` (`2 resets available`) |
| OpenAI | `{oai_plan}`; `{oai_session_*}` and `{oai_weekly_*}` with `_pct`, `_reset`, `_elapsed`, `_pace`, `_pace_indicator`; `{oai_code_review_pct}`, `{oai_credit_balance}`; `{oai_spend_pct}`, `{oai_spend_reset}` (a Business account's individual spending limit, empty without one; with no 5h or 7d window `{session_pct}` and `{session_reset}` carry it too), `{oai_local_msgs}`, `{oai_cloud_msgs}`; `{oai_extra_limits}` (each named limit with its highest window, `Spark 34% · gpt-reserve 71%`) and `{oai_unavailable_models}` (comma separated), both empty when there are none; `{oai_resets_available}`, `{oai_resets}` |
| Z.AI | `{zai_plan}`; `{zai_session_*}`, `{zai_weekly_*}`, `{zai_mcp_*}` with `_pct`, `_reset`, `_elapsed`, `_pace`, `_pace_indicator` |
| OpenRouter | `{or_label}`, `{or_balance}`, `{or_total}`, `{or_used}`, `{or_used_today}`, `{or_used_week}`, `{or_used_month}`, `{or_consumed_pct}`, `{or_free_tier}`, `{or_limit}`, `{or_limit_remaining}` |
| DeepSeek | `{ds_balance}`, `{ds_granted}`, `{ds_topped_up}`, `{ds_available}`, `{currency}`; `{ds_pct}` (share of the balance tank consumed, empty without a tank) |
| Kimi | `{kimi_plan}`; `{kimi_window_*}` and `{kimi_weekly_*}` with `_pct`, `_reset`, `_elapsed`, `_pace`, `_pace_indicator`, `_used`, `_limit`, `_remaining` (the API's counts); `{kimi_monthly_pct}`, `{kimi_monthly_reset}` (the monthly pool has no pace and no counts) |
| Ollama Cloud | `{oll_plan}`; `{oll_session_*}`, `{oll_weekly_*}`, `{oll_monthly_*}` with `_pct`, `_reset`, `_elapsed`, `_pace`, `_pace_indicator`; on a credits plan `{oll_balance}`, `{oll_allowance}`, `{oll_purchased}`; `{oll_cost}` is always `-`, kept so older formats render[^ollama] |
| Moonshot | `{mns_balance}` (available), `{mns_voucher}`, `{mns_cash}`, `{mns_pct}` (share of the balance tank consumed, empty without a tank), `{currency}` |
| MiniMax | `{mnx_session_*}`, `{mnx_weekly_*}`, `{mnx_video_*}`, `{mnx_video_weekly_*}` with `_pct`, `_reset`, `_elapsed`, `_pace`, `_pace_indicator` (the video ones empty when the plan has no video pool); `{plan}` is `MiniMax Token Plan` |
| Mistral | `{mis_api_pct}`, `{mis_api_reset}`, `{mis_vibe_pct}`, `{mis_vibe_reset}`, `{mis_api_budget}`, `{mis_vibe_budget}`, `{mis_payg}` (`on`/`off`), `{mis_plan}`; `session_*` is the API budget and `weekly_*` Vibe Code, with no pace |
| Grok (xAI) | `{grok_balance}`, `{grok_pct}` (share of the balance tank consumed, empty without a tank), `{currency}` |
| Custom provider | `{custom_plan}`, `{custom_<i>_pct}`, `{custom_<i>_reset}` for each metric, counting from 0 ([custom provider setup](/features/custom-provider-setup.md)) |

# Examples

| Format | Shows |
| --- | --- |
| `{session_pct}% · {session_reset}` | `42% · 3h 12m`; `42%` without a reset; `95% · 3h 12m !` near the limit |
| `{session_pct}%` | `42%` (compact, good with several pinned vendors) |
| `{session_pct}% {session_pace} · W {weekly_pct}%` | `42% ↑ · W 18%` |
