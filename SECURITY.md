# Security

## Supported version

Only the [latest release](https://github.com/wilfison/ai-usagebar/releases/latest)
gets fixes.

## Reporting a vulnerability

Use the private form on GitHub: the **Security** tab of this repository, then
**Report a vulnerability**. Please do not open a public issue for it, and never
paste a key or a credentials file in a report.

## What the extension reads, keeps and sends

- It reads the API keys you give it and, for Claude, Codex and Kimi, the login
  file of the official CLI. When it renews one of those logins it writes the new
  tokens back to that file.
- Keys typed in the settings are kept in your keyring. Without a keyring they
  are kept in plain text in dconf, and the settings say so.
- The cache (`~/.cache/ai-usagebar/`) holds the figures shown and the message of
  the last error, with your keys removed. Keys are never logged.
- Each key or login goes only to its own provider, over HTTPS. The one exception
  is a custom provider for which you turned on **Allow plain HTTP**.
- There is no telemetry.

The details are in [docs/architecture/secrets.md](docs/architecture/secrets.md).

## Trust in updates

**Releases are not signed.** The checksum published with a release catches a
broken download, not a malicious one. Whoever controls this project's GitHub
account, or a token that can write to it, can publish a release, and that
release runs inside `gnome-shell`, with access to your keyring and to the CLI
logins, for everyone who clicks **Update**. This risk is known and accepted.

Nothing is installed without that click. To take the button away, turn off
**Install updates from the notification** under *Behavior* in the settings; you
can then read a release before installing it yourself.
