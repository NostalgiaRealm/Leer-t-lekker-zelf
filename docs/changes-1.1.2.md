# Learning Land 1.1.2

## Continuing a game

If you played in an earlier version, open the same edition on the same device and select your player. The game reads earlier local records automatically. Compatible issues share the player list, badges and puzzle rewards. Dutch issue 29 has a different save folder on the original discs and keeps a separate list. Christmas also has its own interface. See [progress and controls](../README.md#controls-and-progress) before changing browsers or computers.

## Changes you can try

| Where | What changed |
| --- | --- |
| The playground in issue 1 | Cancel exit to get back to the playground, then confirm. The door stops accepting clicks once the credits begin. |
| Jiggle in the first few issues | Help now describes the current puzzle state. The Home arrow also works on the empty Portuguese issue 2 board. |
| Sue in issue 3 | Ask for directions before rolling the die. A reminder no longer interrupts the directions. |
| Biff in issue 8 | You can skip the speech without losing the next question. The animal clues, reminders and Help remain available on replays. |
| Milly in issue 9 | The question mark plays the instructions during football practice. |
| Tim in issues 11 and 16 | Speech and movement finish in the right order. Aubergines 9, 10 and 12 start dragging on the first attempt. Tomato 10 counts when dropped on the pizza. |
| Funstation in issues 35 and 43 | The banana clock starts after the instructions. Both the banana game and the beach ball give instructions during play. |
| Localized activities | Corrected misplaced buttons, text entry, image scaling, speech references, wrong-answer feedback and puzzle rewards. |
| Activity printing | Additional checks cover drawing sheets, printed scenes, landscape pages and the original bitmap formats. Use Save as PDF for a file. |

## How this was tested

The collection has 540 numbered editions with six activities each and a Christmas edition with two. A different pressing of the same issue may have a different player program, artwork or voice recording. The [edition table](coverage.md) identifies the preferred copies.

- Across the development builds, automated player input reached at least one completion or repeat loop in each of 3,242 activities. The primary difficulty tests covered 1,080 Tim runs, 1,076 Milly runs and 26 Sue runs.
- A comparison for each of the 541 editions entered a common activity with the Windows game under Wine. Of these comparisons, 516 used unmodified game files, 18 used repaired media and seven used additional audio timing assistance. 105 used the normal clock. These samples cover entry and matching audio requests. They do not establish original-game agreement for every possible click, random draw or recording.
- Repeated play covered mistakes, hints, rewards, exit, reload and a continuous player record across the last two Dutch issues. Separate browser checks exercised touch, sound, skipping, saving and PDF export. Screen capture from the toolbar was checked in every edition. Original activity print commands were checked separately.
- The [packing checks](runtime-data.md) reconstruct the same 218,523 distinct objects in both layouts. The browser requests ranges when needed. Each desktop archive includes all the game data.

Windows tests use Wine on Linux. Both Mac packages receive archive, code signature and resource checks. Native Windows and macOS gameplay and output on a physical printer have not been verified. A few regional restorations still use recordings in another language. The [repair notes](repairs.md) identify these cases.
