<div align="center">

<img src="https://raw.githubusercontent.com/wilfison/ai-usagebar/main/icons/mascot-happy.svg" width="128" alt="The AI Usage Bar mascot, a smiling robot">

# AI Usage Bar

**See how much of your AI plan you have left, right in the GNOME top bar.**

[![Latest release](https://img.shields.io/github/v/release/wilfison/ai-usagebar?label=release&color=3584e4)](https://github.com/wilfison/ai-usagebar/releases/latest)
[![GNOME Shell 47 to 51](https://img.shields.io/badge/GNOME%20Shell-47%20to%2051-4a86cf?logo=gnome&logoColor=white)](#-install)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

![AI Usage Bar: the popup under the panel label as usage rises, its bars turning from green to orange and red, with pace and reset countdowns](https://raw.githubusercontent.com/wilfison/ai-usagebar/main/screenshots/popup.webp)

</div>

## ✨ What it does

- 📊 Shows your usage as a small label in the top bar, like `42% · 3h12m`.
- 🚦 Turns green, orange or red as you get close to the limit.
- 🖱️ Click it for the full picture; scroll over it to switch providers.
- 🖥️ Keeps an optional card on the desktop, always in sight.
- 📌 Pin several providers to watch them side by side.
- 🔔 Notifies you before you hit the limit, and before a weekly quota goes to waste.
- 🪣 Turns a prepaid balance into a bar, once you say how much you put in.
- 🔒 No tracking: your keys only go to the provider they belong to.

## 💙 Why this one

- **Nothing else to install.** No companion app, command-line tool or background
  service: the extension talks to the providers by itself.
- **Updates in one click.** When a new version is out, press **Update**: it
  downloads, checks and installs the release. Log out and back in, and you are on it.
- **On the panel and on the desktop.** Keep a small label in the top bar, a card
  with every provider on the desktop, or both.

## 😊 The mascot

Its mouth is a usage bar, and its mood tells how close you are to the limit:

| <img src="https://raw.githubusercontent.com/wilfison/ai-usagebar/main/icons/mascot-happy.svg" width="80" alt="Happy mascot"> | <img src="https://raw.githubusercontent.com/wilfison/ai-usagebar/main/icons/mascot-suspicious.svg" width="80" alt="Suspicious mascot"> | <img src="https://raw.githubusercontent.com/wilfison/ai-usagebar/main/icons/mascot-angry.svg" width="80" alt="Angry mascot"> | <img src="https://raw.githubusercontent.com/wilfison/ai-usagebar/main/icons/mascot-sparking.svg" width="80" alt="Sparking mascot"> | <img src="https://raw.githubusercontent.com/wilfison/ai-usagebar/main/icons/mascot-broken.svg" width="80" alt="Broken mascot"> |
| :---: | :---: | :---: | :---: | :---: |
| **Happy** | **Suspicious** | **Angry** | **Sparking** | **Broken** |
| up to 49% | 50% to 74% | 75% to 89% | 90% to 99% | 100% |

You meet it at the bottom of the popup, in the mood of your fullest provider, and
in the notifications. To have it on the top bar too, turn on **Mascot instead of
the logo** under *Panel* in the settings.

## 🤖 Supported providers

| Provider | What you see | What you need |
| --- | --- | --- |
| **Anthropic (Claude)** | Session and weekly usage, model limits, extra usage, credits, plan | Be logged in to [Claude Code](https://claude.com/claude-code) |
| **OpenAI (Codex)** | 5h and weekly usage, code review, credits | Be logged in to [Codex CLI](https://github.com/openai/codex) |
| **Z.AI / GLM** | Plan usage and reset times | API key |
| **OpenRouter** | Credit balance and usage | API key |
| **DeepSeek** | Balance, optional tank bar | API key |
| **Kimi** | Weekly quota and 5h window, plan | Be logged in to Kimi Code, or an API key |
| **Ollama Cloud** | Session and weekly usage, or monthly credits | API key ([create one](https://ollama.com/settings/keys)) |
| **Moonshot** | API balance (global or China), optional tank bar | API key |
| **MiniMax** | Token Plan interval and weekly usage, video pool | Token Plan API key |
| **Mistral** | Monthly API and Vibe Code budgets | API key with billing read access |
| **Grok (xAI)** | Prepaid API credit, optional tank bar (not the SuperGrok plan) | xAI management key |
| **Custom** | Anything from your own JSON endpoint | URL and an optional key |

The providers you already use turn on by themselves. Claude, Codex and Kimi need no setup once you are signed in to Claude Code, Codex or Kimi Code: the extension reads the login those tools saved, also when you sign in later (it looks each time it starts, such as at your next login). An API-key provider turns on if its environment variable is already set the first time the extension sees it. Turn one off and it stays off.

## 📦 Install

You need **GNOME Shell 47 to 51**. Releases are published only here on GitHub.

**1.** Download and install the latest release:

```bash
cd /tmp && \
  curl -fsSLO https://github.com/wilfison/ai-usagebar/releases/latest/download/ai-usagebar@wilfison.shell-extension.zip && \
  gnome-extensions install --force ai-usagebar@wilfison.shell-extension.zip
```

**2.** Log out and back in, then turn it on:

```bash
gnome-extensions enable ai-usagebar@wilfison
```

Later versions install from the **Update** button of the new version
notification or of the popup; log out and back in to run them.

## ⚙️ Setup

Open the settings with the ⚙️ button at the bottom of the popup (or run
`gnome-extensions prefs ai-usagebar@wilfison`).

1. Go to **Vendors** and switch on the providers you use that are not on yet.
2. Paste the API key where one is needed. You can also set it as an environment
   variable (`ZAI_API_KEY`, `OPENROUTER_API_KEY`, `DEEPSEEK_API_KEY`,
   `KIMI_API_KEY`, `OLLAMA_API_KEY`, `MOONSHOT_API_KEY`, `MINIMAX_API_KEY`,
   `MISTRAL_API_KEY`, `XAI_MANAGEMENT_KEY`). Moonshot and MiniMax also ask for
   the region: **Global** or **China**. Grok takes a *management* key from
   [console.x.ai](https://console.x.ai), not the API key you use to call the models.
   A pasted key goes to your keyring, the safer place: every app the shell opens
   can read a variable, and it must be set in `~/.config/environment.d/`, not in
   `.bashrc` (see *Credential paths and variables* under [Advanced](#-advanced)).
3. Under **General**, pick where the label goes, what it shows and how often it
   refreshes.

![The preferences window with its sidebar](https://raw.githubusercontent.com/wilfison/ai-usagebar/main/screenshots/preferences.png)

## 🖥️ Desktop widget

<img align="right" width="300" alt="The desktop widget: a card with tabs for each provider and its usage bars" src="https://raw.githubusercontent.com/wilfison/ai-usagebar/main/screenshots/widget.png">

A card on the desktop, behind your windows, with every provider you switched
on. Turn it on under *Desktop widget* in the settings, where you also pick:

- **Layout**: tabs, one provider at a time, or a list with all of them.
- **Show details**: also the plan, credits, sessions and usage trend.
- **Position**: the corner, the margins and the monitor.

It follows the light or dark shell theme, and
[Blur my Shell](https://github.com/aunetx/blur-my-shell) blurs it when installed.
While it is on, every enabled provider is refreshed on the timer and can notify you.

<br clear="right">

## 💡 Good to know

| | |
| --- | --- |
| ⌨️ **Keyboard** | `Super+U` opens the popup, the arrows move between providers, `Enter` opens one and `F5` refreshes it. |
| ⏸ **Offline** | If a refresh fails, the last numbers stay on screen with a `⏸` mark for up to 7 days. |
| ⏳ **Refresh** | Every 5 minutes at most (providers block faster checks). If a provider asks to slow down, it waits about 5 minutes, or as long as the provider says, up to an hour. |
| 🔔 **Alerts** | One notification per window at 97% (you can change it); click it to open that provider. In Do Not Disturb it waits in the list in silence, except at 100%. Another only after usage drops or resets. A weekly window that will reset with half its quota unused also warns you, once, the day before; both numbers can be changed in *Behavior*. |
| ▲ **Outages** | When Claude or Codex has an incident, its name turns yellow, orange or red in the popup. |
| 🆕 **Updates** | A notification tells you once when a new version is out, with **Update** and **What's new** buttons; the popup keeps both. Update downloads the latest release from GitHub, checks its SHA256 and installs it; log out and back in to run it. Turn the button off in *Behavior*. |

## 🌍 Languages

The extension follows your session language. Besides English, it is available in:

| | |
| --- | --- |
| 🇧🇷 Portuguese (Brazil) | 🇮🇹 Italian |
| 🇪🇸 Spanish | 🇯🇵 Japanese |
| 🇫🇷 French | 🇷🇺 Russian |
| 🇩🇪 German | 🇨🇳 Chinese (Simplified) |

The translations are **generated by AI** and have not all been reviewed by native
speakers. If something reads wrong or unnatural, please
[open an issue](https://github.com/wilfison/ai-usagebar/issues) with the text you
see and how it should read.

## 🔒 Privacy

- Keys and logins are read on your computer and sent **only** to their own provider, over HTTPS.
  The one exception is a custom provider with **Allow plain HTTP** turned on.
- Requests for Claude and Codex carry the User-Agent of the official CLI, and a
  renewed Claude, Codex or Kimi login its client id: the login belongs to the
  CLI, and Claude's usage endpoint turns other clients away.
- **No telemetry, no analytics.** The only other requests are a daily update check
  to GitHub and the Claude / OpenAI status pages. Both can be turned off. The
  release zip is downloaded only when you click **Update**.
- The desktop widget, off by default, is always on screen, also in screenshots and
  when you share it. Unless you turn on **Show details**, it leaves out your plan,
  your Claude Code sessions and the text of errors. A provider with no usage limit
  still shows its balance.
- Only the numbers shown in the popup and the message of the last error, without
  your key, are cached, in `~/.cache/ai-usagebar/`. Keys are never copied or logged.
- Keys you paste in the settings are kept in your **keyring** (GNOME Keyring),
  not in plain text, and keys saved by older versions move there on their own.
  Without a keyring they stay in plain text in dconf and the settings warn you.
  The keyring is the recommended place: an environment variable is readable by
  every app you open. If the keyring is locked, the
  popup says so and waits for you to unlock it: it never asks for the password.
  Only GNOME Keyring was tested (KWallet and KeePassXC offer the same service,
  untested). Removing the extension leaves the keys in the keyring: delete the
  "AI Usage Bar" entries in *Passwords and Keys*, or run
  `secret-tool clear key <setting>` (e.g. `zai-api-key`).
- [SECURITY.md](SECURITY.md) says how to report a vulnerability and what you trust
  when you click **Update**.

## 🧩 Advanced

| Guide | What it covers |
| --- | --- |
| 🏷️ [Customize the label](docs/features/label-placeholders.md) | Every `{token}` you can put in the panel label and popup rows |
| 🔌 [Add your own provider](docs/features/custom-provider-setup.md) | Turn any JSON endpoint into a provider, with a full example |

<details>
<summary><b>Several providers on the panel</b></summary>

Under *Panel* → *Vendors on the panel*, switch on the ones to pin. Each gets its
own logo and label; clicking one opens the popup on it. While any is pinned,
scrolling does nothing. A segment shows `…` while loading, `⚠` on an error
and ends in `!` close to a limit.
Only providers on the panel are refreshed on a timer (all of them with the
desktop widget on); the others refresh when you open them or press "Refresh all". In the center of the panel, a short format
such as `{session_pct}%` keeps the clock in place.

</details>

<details>
<summary><b>Balance currency (DeepSeek)</b></summary>

A DeepSeek account can hold a USD and a CNY balance. By default the extension
shows the USD one, or the CNY one when there is no USD balance. On the DeepSeek
page, **Balance currency** picks one explicitly; if the account has no balance
in it you get an error instead of the other currency.

</details>

<details>
<summary><b>Balance tank (DeepSeek, Moonshot, Grok)</b></summary>

These providers only report how much money is left, so there is no bar. On the
provider's page, set **Balance tank** to how much you put in (in the
currency shown). The popup then shows a bar like `75% of $200.00 used ($50.00 left)`,
the label colors follow how much is spent, and `{session_pct}` (also `{ds_pct}`,
`{mns_pct}` or `{grok_pct}`) carries the percentage. Set it back to 0 for the plain balance.

</details>

<details>
<summary><b>Claude Code context monitor</b></summary>

On the Anthropic page, **Show session context** lists your latest Claude Code
sessions and how full each context window is, and says how many of them are
working or waiting for you. It reads `~/.claude/projects` and the session state
files in `~/.claude/sessions` only while the option is on. Set a window size to see a percentage instead of a token
count.

</details>

<details>
<summary><b>Credential paths and variables</b></summary>

- Claude: `~/.claude/.credentials.json` (refreshed automatically).
- Codex: `~/.codex/auth.json`.
- Kimi: `~/.kimi-code/credentials/kimi-code.json` (refreshed automatically), used
  only without an API key.
- Mistral: the key must be allowed to read billing usage (the organization
  needs the `see_org_inference_usage` permission); the card says so when it
  is not.
- MiniMax: a Token Plan key, for the region it was created in; a pay-as-you-go
  key does not work.
- Grok: a management key of a whole organization, not of one team, also needs
  the **Team ID** on the provider's page.
- OpenRouter also takes an optional management key
  (`OPENROUTER_MANAGEMENT_API_KEY`) to list your two latest models.
- An environment variable wins over the key typed in settings. Variable names and
  these paths can be changed in settings.
- Set a variable in a file of `~/.config/environment.d/`, e.g. `ai.conf` with the
  line `ZAI_API_KEY=...`; it counts from the next login. An `export` in `.bashrc`
  or `.zshrc` does not reach GNOME Shell.
- That file is plain text, and the variable is handed to every app the shell
  opens and to your systemd user services. The keyring has neither problem.

</details>

## 🛠️ For developers

There is no build step: GNOME Shell loads the JS as is. To see the extension in
action, start a nested GNOME Shell in a window:

```bash
make run
```

Other `Makefile` targets (`make` lists them all):

```bash
make test        # unit tests (gjs)
make lint        # hygiene lint
make eslint      # needs `npm ci`
make validate    # metadata.json + schema
make i18n-check  # translation catalogs
make docs-check  # the docs/ knowledge bundle
make headless    # an isolated headless gnome-shell (tools/headless.sh)
make logs        # follow the gnome-shell journal
make pack        # build the installable zip
```

<details>
<summary>Dependencies</summary>

```bash
# Ubuntu
sudo apt install gjs libglib2.0-bin gettext gir1.2-soup-3.0 mutter-dev-bin
# Arch
sudo pacman -S gjs glib2-devel gnome-shell gettext libsoup3 mutter
```

</details>

How it works inside is in [`docs/`](docs/index.md); the short version is
[`CLAUDE.md`](CLAUDE.md). Issues and pull requests are welcome. Found a bug?
[Open an issue](https://github.com/wilfison/ai-usagebar/issues).

## 📄 Credits and license

Inspired by the [`akitaonrails/ai-usagebar`](https://github.com/akitaonrails/ai-usagebar)
Waybar widget. [MIT license](LICENSE).

Provider names and logos in [`icons/`](icons/) ([sources](icons/README.md)) only
identify each service; they belong to their owners, with no affiliation implied.
Turn **Show vendor logos** off to show short codes instead.
