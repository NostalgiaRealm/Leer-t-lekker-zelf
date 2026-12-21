# Learning Land 1.1.5

[Play in your browser](https://games.nostalgiarealm.com/leertlekkerzelf/) · [Ready to Play](https://www.nostalgiarealm.com/ready-to-play/)

Choose your language and click an issue. The game loads automatically. The optional desktop apps include the entire collection for offline play.

This release makes the browser game cope with a busy web server, and lets anyone build and host the game from this source. The activities, game data and saves are the same as in 1.1.4. Your existing progress carries over automatically.

| Where | What changed |
| --- | --- |
| Busy server | When the server answers "too many requests" (HTTP 429) or "unavailable" (HTTP 503), the game waits and tries again instead of stopping. It follows the server's `Retry-After` time, or else waits 1, 2, 4, 8, 16 and then 30 seconds. All downloads share one pause, so the game does not keep knocking. A small notice says it is waiting for the server. If a file still fails, the notice names it and offers Retry, and the game continues where it was. |
| Starting up | The launcher's own files and the game's worker are also retried after a refusal, instead of showing "The game worker could not start". |
| Build it yourself | A tagged checkout builds the same browser game and the four desktop downloads with [one documented tool](docs/building.md). The game data comes from 23 numbered parts attached to this release on GitHub, each checked by SHA-256. You do not need the discs, an account or the maintainer's files. |
| Host it yourself | [The hosting guide](docs/hosting.md) lists the folder, MIME types, headers, range and cache settings for serving the game on another website, and how many requests a visit makes. |

## What was tested

- **Played through:** Dutch issue 1 from a fresh profile with real input in Chromium, Firefox and WebKit, and with touch in Android Chrome. The run included a wrong and a correct answer, Help, the reward, Home, and a relaunch with progress and settings kept.
- **Smoke-loaded:** all 541 editions, in both the web and desktop layouts.
- **Checked:** saves and awards, printing to PDF, skipping, fullscreen, resizing and rotation, memory headroom, the [busy-server cases](evidence/request-limits.json), the [upgrade from 1.1.4](docs/validation.md#upgrade-from-114-to-115) with open tabs and returning players, and each desktop ZIP to its first screen (Windows in a fresh Wine prefix).
- **Built from public inputs:** a fresh clone of this tag rebuilt the browser game and all four desktop ZIPs from the published data parts. That browser build was then played from a separate website origin.
- **Not tested:** real Windows or macOS hardware, real phones and a physical printer. In headless WebKit under heavy load, a mouse click occasionally failed to enter a letter, as it did on 1.1.4. The cause is open. See [the 1.1.5 test record](docs/validation.md#what-the-115-tests-cover).

Full functional parity testing was not repeated for 1.1.5, because the game data and compiled players are byte-identical to 1.1.4. The 1.1.4 comparison with the original program still applies to the activities.

- The launcher includes 541 editions, covering 335 language and issue combinations and all 58 Dutch issues.
- [What changed in 1.1.4](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases/tag/v1.1.4).
