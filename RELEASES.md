# Learning Land 1.1.7

[Play in your browser](https://games.nostalgiarealm.com/leertlekkerzelf/) · [Ready to Play](https://www.nostalgiarealm.com/ready-to-play/)

Choose your language and click an issue. The game loads automatically. The optional desktop apps include the entire collection for offline play.

**Fixed:** when a download ended early or the connection broke, loading could stop or ask you to try again. In Firefox it could stay on the loading screen. The game now waits and asks again by itself.

The activities, game data and saves are the same as in 1.1.6. Your existing progress carries over automatically. 1.1.7 builds from the same 23 data parts, attached to the [v1.1.5 release](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases/tag/v1.1.5). [Build steps](docs/building.md).

## What was tested

- **For 1.1.7:** the first download of every whole start-up data file was cut in half, broken off or refused by a local server. The game asked for each again by itself and started. Cut downloads were tested in Chromium, Firefox and WebKit, broken connections in Chromium and Firefox, refusals (429 and 503) in Chromium.
- **Start of the desktop packages and the website update:** results in [the test record](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/blob/main/docs/validation.md#what-the-117-tests-cover), added after the release.
- **Not repeated:** play-throughs, Android and the start of all 541 editions. The game data is byte-identical to 1.1.6 apart from the version number in the catalogue, so [the 1.1.6 results](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases/tag/v1.1.6) apply.
- **Not tested:** real Windows or macOS hardware, the macOS apps beyond signature and resource checks, real phones and a physical printer. In headless browsers with a starved CPU, a mouse click on the name screen occasionally fails to enter a letter, as it did in 1.1.4 to 1.1.6. The cause is still open.

**Full functional parity testing was not run for 1.1.7.** The game data and compiled players are byte-identical to 1.1.4, whose comparison with the original program still applies to the activities.

- The launcher includes 541 editions, covering 335 language and issue combinations and all 58 Dutch issues.
- [What changed in 1.1.6](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases/tag/v1.1.6).
