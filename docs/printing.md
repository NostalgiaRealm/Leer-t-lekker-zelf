# Printing and PDF

In an activity, finish the drawing or worksheet and select its original printer button. The preview shows what that program sent to the printer. For a picture of the current scene, use the toolbar printer or press **Ctrl+P** (**⌘P** on Mac). The toolbar is available in all editions, including the ones with no built-in print activity. It captures the game at its original resolution without the launcher controls.

Use **Print** for the system dialog or **Save as PDF** to keep a copy without a printer. The preview stays open so you can make another copy. Close it or press **Escape** to continue in the same activity. If the device has no printing service, save the PDF. Desktop printing and PDF export work offline.

## How pages are produced

- The Windows host exposes a virtual A4 printer at 300 dpi. A full portrait sheet is 2480 × 3508 pixels. The original drawing and report routines choose their orientation and content. Screen captures and print artwork can have lower source resolutions.
- The player groups pages from each document, discards aborted jobs, converts BGRA to RGBA and sends the pages to the preview. Some games also open an empty outer document around another print job. The host skips that unused outer sheet.
- The built-in PrintScreen command queries the virtual printer and requests a 16-colour screen copy. Its two-pixels-per-byte format is preserved. The oversized screen print from Portuguese issue 25 is scaled to fit one page with its source aspect ratio intact.
- Report generation uses the original compiled mPrint module. The translator preserves the Delphi string comparison result and signed decimal exponent across helper calls, and handles the x86 byte swap used in palette conversion.
- The virtual disc resolves print artwork under the original image folders and shortened Dutch filenames. It never follows an old authoring path onto the computer's real drives. Three layout files are missing on the Russian discs for issues 2 and 3. The port reconstructs their placement in memory using the original recipes, certificates and script variables. The archived discs stay unchanged.
- The web player uses print-specific CSS and a separate lossless PDF encoder. The desktop app uses a local print service and a system save dialog. No print server or account is required.

## Verification

Run `node tools/web/check-print.mjs` for colour, odd-width 4-bit bitmap and oversized-page checks. Run `node tools/content/print-check.mjs work/release/1.1.1/runtime` to verify the original layout paths and image hashes. To exercise each release after [staging](runtime-data.md), run the local web server in one terminal and the browser test in another. Make Playwright available as `playwright` or set `PLAYWRIGHT_MODULE` to its module entry point. Set `CHROME` to a Chromium executable if needed.

```sh
STAGED=1 STAGED_WEB=1 PORT=8656 node tools/serve.mjs
```

```sh
LEARNING_LAND_URL=http://127.0.0.1:8656/ node tools/web/print-editions.mjs
```

Supply numeric release IDs after the script name to select individual cases. The check opens actual editions, uses the toolbar, reads the PDF back and compares its RGB pixels to the preview. It closes the preview and samples keyboard and browser paper output. No job goes to a physical printer.

For a separate in-game check, open Dutch issue 1, select the smiley, choose the green circle and place a hippo on the drawing. Select the orange printer, save twice and close. Check both PDFs against the drawing and confirm that the drawing remains editable. Dutch 40 has a three-part cat in the museum activity. Dutch 41 and 58 exercise the later printing system. Run dialogue, file and controller checks separately. A startup or screen-print check does not exercise every puzzle, branch or printer driver.
