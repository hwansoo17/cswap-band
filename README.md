# cswap-band

A band above the Claude Code prompt for [claude-swap](https://github.com/realiti4/claude-swap) (`cswap`): see the active account's usage limits and today's cost, switch accounts from a dropdown, and turn auto-switch on or off, without leaving VS Code or the terminal.

This is an **unofficial** add-on. It does not change claude-swap; it calls the `cswap` command and reads its JSON output.

```
 From the cswap-band plugin
┌─────────────────────────────────────────────────────────────────────────┐
│  [ work              ⌄ ]    ╭─╮ 20%           ╭─╮ 50%            $3.15  │
│  ● [        Auto       ]    ╰─╯ 5h · 1h 2m    ╰─╯ 7d · 5d 12h    today  │
└─────────────────────────────────────────────────────────────────────────┘
```

In VS Code: the account dropdown sits over the Auto button and its on/off dot, then the 5-hour and 7-day rings, each beside its figure, then today's cost.

## Requirements

- Claude Code: the VS Code extension, the desktop app or the terminal
- claude-swap 1.5 or later: `uv tool install claude-swap`
- At least one account added with `cswap add` (the account you are signed in with) or `cswap login` (another one)

Tested on macOS with claude-swap 1.5.0, in Claude Code 2.1.340 (the VS Code extension) and 2.1.327 (the terminal). Linux and Windows are untested.

## Install

In Claude Code:

```
/plugin marketplace add hwansoo17/cswap-band
/plugin install cswap-band@cswap-band
```

Start a new session and the band appears above the prompt. To remove it: `/plugin uninstall cswap-band@cswap-band`.

## What the band shows

In VS Code and the desktop app the band is one card. Claude Code draws the frame and the "From the cswap-band plugin" label around every plugin's band.

- **Account**: a dropdown showing the account in use (`Switching…` while a switch runs). It lists every other account with a note (`alice — 41%`, `alice — limited` when it has hit a limit, `alice — sign in again` when its login expired) and `Best available`, which lets cswap pick the account with the most room. Pick one to switch to it.
- **Auto**: the button under the dropdown turns auto-switch on or off. The dot before it is green when auto-switch is on and grey when it is off. When auto-switch hits a problem a `⚠` button appears beside them; press it to see the last error.
- **Rings**: the active account's 5-hour and 7-day limit usage, with the time until each resets (or how old the figure is, when cswap could not refresh it). A ring turns yellow at 80% and red at 95%.
- **Today**: what the active account has spent today, at API prices (see [Cost](#cost)).

In the terminal the same facts fit on one line, with an account list that opens below it.

The text follows your theme. The rings and dots are small images, which cannot take theme colours, so their colours are fixed ones chosen to read on light and dark themes alike.

The band reads `cswap list` when a session starts, every minute, and right after a switch. After each reply it updates the active account's usage from the limits Claude Code itself just received, so it does not wait for the next poll.

## Auto-switch

Auto-switch is **off** by default. When it is on, the band runs `cswap auto --once` every minute and after each reply, and cswap switches to another account when the active one passes its threshold. If several Claude Code windows are open, only one of them does the checking; if that window closes or stops, another takes over within a few minutes. The on/off setting is shared by every window.

The rules are claude-swap's own: its threshold, strategy and cooldown. Change them with `cswap config` or `cswap threshold`, for example:

```
cswap config set autoswitch.threshold 80
cswap threshold 2 70
```

## Cost

Cost is **estimated at API prices** from Claude Code's own `/cost` figure. It is not your subscription bill. Each reply's cost is added to the account that was signed in when the reply finished. Counting starts when you install the plugin; earlier usage is not included.

## Data stored

The band keeps its files in `~/.config/cswap-band` (or `$XDG_CONFIG_HOME/cswap-band`):

- `ledger/<date>.<session>.jsonl`: one line per reply, with the time, the account's email, the session id and the amount in US dollars
- `auto.json`: whether auto-switch is on
- `auto-leader.json`: which window runs the auto-switch check

It stores no credentials or tokens. Nothing is sent anywhere.

## Troubleshooting

- **`cswap not found`**: VS Code may not see your shell's `PATH`. The band also looks in `~/.local/bin`, where `uv tool install` puts `cswap`. Install it there, or start VS Code from a terminal.
- **`No accounts · run cswap add`**: add the account you are signed in with: `cswap add`.
- **The band does not change after an update**: start a new Claude Code session.

## Development

```
claude plugin test .
claude plugin validate .
```

## License

MIT
