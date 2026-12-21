# Learning Land 1.1.6

[Play in your browser](https://games.nostalgiarealm.com/leertlekkerzelf/) · [Ready to Play](https://www.nostalgiarealm.com/ready-to-play/)

Choose your language and click an issue. The game loads automatically. The optional desktop apps include the entire collection for offline play.

This release fixes fullscreen in the desktop apps. The browser game, the activities, game data and saves are the same as in 1.1.5. Your existing progress carries over automatically.

| Where | What changed |
| --- | --- |
| Desktop apps: fullscreen button | The toolbar's fullscreen button now works in the Windows, Linux and macOS apps. Up to 1.1.5 the app refused the request, so the button did nothing. F11 worked and still does. Escape or the button returns to the window. |
| Desktop app under Wine | After entering or leaving fullscreen, or resizing the window, the game area could stay black until the game drew something new. The app now redraws the window after each change. This only applies when the Windows app runs under Wine. |
| Build it yourself | The game data has not changed, so 1.1.6 builds from the same 23 data parts, attached to the [v1.1.5 release](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases/tag/v1.1.5). [Build steps](docs/building.md). |

## What was tested

- **Desktop fullscreen:** the Windows ZIP in a fresh Wine prefix and the Linux ZIP under a KWin window manager. Tested the toolbar button, Escape, F11 on and off, typing in fullscreen and sound. Under Wine, the visible desktop was also captured at each step and up to 12 seconds afterwards.
- **Desktop packages:** each ZIP was built from a fresh clone of this tag using the published data parts. The Windows (fresh Wine prefix) and Linux ZIPs were played offline in Dutch issue 1: name entry, three rounds of the letter game with one wrong answer, the puzzle piece, a drawing printed to PDF, Home, and a relaunch that restored the saved player. The two macOS ZIPs passed the static signature and resource checks.
- **Smoke-loaded:** all 541 editions, in both the web and desktop layouts.
- **Website:** the [upgrade from 1.1.5](docs/validation.md#upgrade-from-115-to-116) with a returning player, an open tab and an idle tab in Chromium and Firefox, and the seven [busy-server cases](docs/validation.md#what-the-116-tests-cover).
- **Not repeated:** the played-through Dutch issue 1 run in Chromium, Firefox, WebKit and Android Chrome. The browser game's files are byte-identical to 1.1.5 apart from the version number in the catalogue, so [the 1.1.5 results](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases/tag/v1.1.5) apply.
- **Not tested:** real Windows or macOS hardware, fullscreen in the macOS apps, real phones and a physical printer. In headless browsers with a starved CPU, a mouse click on the name screen occasionally fails to enter a letter, as it did in 1.1.4 and 1.1.5. The cause is still open.

**Full functional parity testing was not run for 1.1.6.** The game data and compiled players are byte-identical to 1.1.4, whose comparison with the original program still applies to the activities.

- The launcher includes 541 editions, covering 335 language and issue combinations and all 58 Dutch issues.
- [What changed in 1.1.5](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases/tag/v1.1.5).
