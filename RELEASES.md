# Learning Land 1.1.4

[Play in your browser](https://games.nostalgiarealm.com/leertlekkerzelf/) · [Ready to Play](https://www.nostalgiarealm.com/ready-to-play/)

Choose your language and click an issue. The game loads automatically. The optional desktop apps include the entire collection for offline play.

This release fixes activities that could lose an answer or a reward, block the puzzle board, or play the wrong recording. Your existing saves stay on the same device and carry over automatically.

| Where | What changed |
| --- | --- |
| Flash scenes in issues 16–18 | Sue 16, Funstation 16, Biff 17 and Milly 18 draw their shapes at the original positions again. The translated code rounded one calculation differently from the original program. |
| Jiggle after Help | After you ask for Help, a piece dropped into its opening is placed and saved. Help waited on the wrong recording, so the board ignored the drop. This affected 83 editions of issues 11–17 and 41 later editions, including every copy of issue 58. |
| Leaving during a reward | Clicking Jiggle while the reward announcement still plays no longer loses the piece you just earned. |
| Milly in issue 7 | On Hard, a second Help keeps the letters of opened butterflies visible and opens the right butterfly. |
| Sue in issue 28 | The exit dialog now responds after you cancel it once. |
| Tim in issue 41 | A tie between two candidates announces the first one, as intended. The original read a stale value when it compared the counts. |
| Milly in issue 44 | Hard uses the Hard question on the first try and on the retry. Greek pictures 4 and 8 have their own future-tense sentences again. |
| Dictionary in issue 57 | Rounds now draw from the whole word list of each level instead of always the same eight words. The third joke plays its own pair of recordings. |
| Milly in issue 58 | A letter dropped on a hole that is already filled no longer counts twice, and a word is only credited when all its letters are in place. An object or letter released while a reminder plays is now judged instead of ignored. |
| Saves in issues 57 and 58 | Combining earlier saves keeps each pair of earned pieces together, so the board and the ending recognize them. |
| Dutch catalogue | The spoken line for an issue you do not have plays again in 86 Dutch editions. It is restored from the identical Dutch recording on discs with the same catalogue prompts. |

- The launcher includes 541 editions, covering 335 language and issue combinations and all 58 Dutch issues.
- [Progress and controls](README.md#controls-and-progress) and [printing](docs/printing.md) work as in 1.1.3.
- See the [compiler fixes](docs/recompiler.md#compiler-fixes-in-114), [quick-click input from 1.1.3](docs/frontend.md#quick-clicks-in-113), [earlier activity fixes](docs/changes-1.1.2.md) and [regional recording limits](docs/repairs.md).
