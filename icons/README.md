# Icons

## Provider marks

Monochrome SVGs for the panel badge, the popup's vendor headers and the
preferences pages. Each file is named `<id>-symbolic.svg`, where `<id>` is the
vendor id from `lib/vendors.js`, so the extension finds a mark by name with no
lookup table. The `-symbolic` suffix makes GNOME Shell and GTK recolor it to the
surrounding text color, on light and dark themes. On the panel and in the popup
a mark whose vendor has a `brandColor` in its `meta.js` is drawn in that color
instead.

A vendor without a mark (only the user-named custom provider) uses the
generic `ai-symbolic.svg`. Marks can be turned off in preferences
(**Show vendor logos**), which brings back the text badge and the generic icon.

The marks identify each provider nominatively; no affiliation with or
endorsement by the brand owners is implied.

| File | Used for | Source | Licence |
|---|---|---|---|
| `anthropic-symbolic.svg` | Claude | [Simple Icons](https://github.com/simple-icons/simple-icons) `claude` | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `openai-symbolic.svg` | OpenAI (Codex) | Simple Icons `openai` | CC0-1.0 |
| `deepseek-symbolic.svg` | DeepSeek | Simple Icons `deepseek` | CC0-1.0 |
| `kimi-symbolic.svg` | Kimi | Simple Icons `kimi` | CC0-1.0 |
| `openrouter-symbolic.svg` | OpenRouter | Simple Icons `openrouter` | CC0-1.0 |
| `ollama-symbolic.svg` | Ollama Cloud | Simple Icons `ollama` (`fill="#ffffff"` added) | CC0-1.0 |
| `zai-symbolic.svg` | Z.AI / GLM | [lobe-icons](https://github.com/lobehub/lobe-icons) `zhipu` | [MIT](https://github.com/lobehub/lobe-icons/blob/master/LICENSE) |
| `moonshot-symbolic.svg` | Moonshot | lobe-icons `moonshot` | MIT |
| `minimax-symbolic.svg` | MiniMax | Simple Icons `minimax` | CC0-1.0 |
| `mistral-symbolic.svg` | Mistral | Simple Icons `mistralai` (`fill="#ffffff"` added) | CC0-1.0 |
| `grok-symbolic.svg` | Grok (xAI) | lobe-icons `grok` | MIT |
| `ai-symbolic.svg` | Custom provider, generic fallback | Original to this project | Same as the extension |

The first six, `zai-symbolic.svg`, `moonshot-symbolic.svg`, `minimax-symbolic.svg` and `grok-symbolic.svg` are copied from the
[ai-usagebar](https://github.com/akitaonrails/ai-usagebar) GNOME extension's
`gnome-extension/icons/`, which took them from the sources above.

## Mascot

A robot, original to this project and under the same licence as
the extension. Its mouth is the usage bar and its mood follows the usage, in the
bands of `severityFor()` (`lib/severity.js`), except that only 100% breaks it. Each mood
has a colour version and a `-symbolic` one
drawn on the 16 px grid. Where each one shows is in
[docs/features/mascot.md](../docs/features/mascot.md).

| Mood | Usage | Colour | Symbolic |
|---|---|---|---|
| Happy | up to 49% | `mascot-happy.svg` | `mascot-happy-symbolic.svg` |
| Suspicious | 50% to 74% | `mascot-suspicious.svg` | `mascot-suspicious-symbolic.svg` |
| Angry | 75% to 89% | `mascot-angry.svg` | `mascot-angry-symbolic.svg` |
| Sparking | 90% to 99% | `mascot-sparking.svg` | `mascot-sparking-symbolic.svg` |
| Broken | 100% | `mascot-broken.svg` | `mascot-broken-symbolic.svg` |

`mascot-happy.svg` is the one to use as the project icon.
