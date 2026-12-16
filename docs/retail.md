# Dutch issue 1 in the original player

On 15 December 2026 the supplied compilation's first Dutch issue ran in Wine 11.23 Staging on a 640 × 480 Xvfb screen. The x86 application started from a read-only D drive under Bubblewrap without networking. The prefix, input focus, screenshots and isolated PulseAudio monitor belonged to the test. The tests used the same prefix for the replay. These observations describe the retail executable, separately from any Windows package results.

The isolated Xvfb screen used 24-bit colour with TCP disabled. The logged guest invocation was `wine 'D:\LEER_T_LEKKER_ZELF_01.exe'`. The executable SHA-256 is `4c4550366a811e535e96aaca9abb72bb7b8d47134edb5be7a11917641114eace`. A separate timed intro capture was used to verify the video coordinates. It ended at its timeout. The original gameplay and replay checks used the in-game exit.

- The logo movie uses a 496 × 192 child at (67, 390) in the 640 × 480 client. Wine crops it at the bottom edge. The playground title and six name slots follow the song.
- Choose an empty slot, type Ada, accept at (439, 262), choose the rocket at (462, 48) and accept at (441, 259). The initial save had 51 bytes with CRLF line endings.
- In the playground, use the rabbit on the left at (188, 168). Choose the blue easy button at (235, 172). The introductory prompts present five words. Tile positions can vary across runs.
- In the observed layout, the watering can at (178, 84) with W at (276, 87) cleared both selections after the response. The watering can with G at (474, 83) left a green matched pair. The monitor matched the disc's M01_0440.WAV on the wrong answer and M01_0430.WAV on the right one. Normalized correlations in 0.6-second windows were 0.9993 and 0.9572. See [measurements](../evidence/retail-speech.json) and [analysis script](../tools/validation/retail-speech.py).
- Complete three rounds of five pairs each. Three dots light. Open the puzzle at (206, 448), catch the moving house piece and place it in the upper left near (240, 50). The player wrote `1b|` to the third line of `C:\Leer_t_lekker_zelf\LL_data\Player1.LLD`. The resulting file was 54 bytes.
- Home at (34, 449) returns to the playground. Exit via (606, 453) and confirm at (374, 198). Relaunch, choose the rocket profile and reopen the puzzle. The stored piece was present. The PNG captures after placement and after relaunch have identical SHA-256 hashes. See [frame checks](../evidence/retail-frames.json) and [the video comparisons](video-reference.md).

Audio, frames, the prefix, the save and the disc data stay in private local storage. Timings in the correlation record include pauses for observation.

## Additional comparisons for 1.1.2

The original programs and the port reached a common activity sound and exited normally in one paired run for each of the 541 editions. In 535 pairs at least three activity sound filenames matched. A shared file request does not establish that the samples, timing or pictures were identical. The [validation notes](validation.md) separate repaired input, audio timing adjustments and accelerated Wine runs.

A later Dutch issue 1 test went through three rounds, four mistakes and fifteen correct matches. An incorrect drop was rejected, the correct one was accepted and the placed piece survived a new process. Both saved files matched the port byte for byte. This full comparison covers the described route. Other exercises have different levels of original-game evidence.
