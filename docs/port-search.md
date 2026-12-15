# Existing ports and reusable research

Search completed on 15 December 2026 in Europe/Amsterdam, during acquisition. **No complete or partial playable port of the De Agostini series was identified** in the sources checked. No candidate warranted pausing for a decision on duplicated work. This finding covers the indexed public sources below. Private, unindexed and differently named projects could still exist. If a credible port surfaces, follow the notification and overlap instructions in [the request](request.txt).

## Search coverage

- Searched the web for the Dutch, English, Spanish, Portuguese, Polish, Russian, Italian and Greek game names in the table below, paired with issue names, characters and developer or publisher names. Search terms included remake, port, browser, online, WebAssembly, HTML5, emulator, Android, ScummVM and local-language equivalents. Also checked indexed results on GitHub, GitLab, itch.io, Game Jolt and GitHub Pages. Searches for possible German and French editions yielded no identifiable port.
- GitHub repository searches covered the Dutch variants, both spellings of Aprendilandia, Polish, Russian, Italian and Greek variants, and English with game, De Agostini or At the Playground. A separate public repository query for the quoted English title returned 25 results. GitHub code searches included titles plus `LEER_T_LEKKER_ZELF_01.exe`, `Learning_Land_01.exe`, `Aprendilandia1.exe`, `Ll01gfxl.a5l`, `LL_01.exe`, Biff, Urodziny Bodzia and Nowy dom Bodzia. A connector error for the paired English title and subtitle was retried with `gh search code` and returned zero results. Also checked GitHub issue and commit searches for the Dutch, English and Iberian titles.
- Anonymous GitLab project search returned HTTP 429. Authenticated read-only searches of **public** projects through `glab api` succeeded. The GitLab counts below are search hits before review. Searches with spaces also matched unrelated words and parts of longer names. No result page reached the 100-project limit. GitLab project search covers project metadata. It cannot rule out mentions in unindexed code.
- A local search of sibling project README and AGENTS files found no other port of this series. The supplied infrastructure pointers were inspected separately below.

| Alias or search | Public GitLab results | How the title was identified |
| --- | ---: | --- |
| Leer 't Lekker Zelf · Leer Het Lekker Zelf · LeerLekkerZelf | 0 each | [Dutch educational games archive](https://nationaalarchiefeducatievegames.nl/archief/leer-t-lekker-zelf/) links the 58-part series to its original English title. |
| Learning Land · Learning-Land · LearningLand | 43 · 5 · 0 | [De Agostini catalogue](https://www.myabandonware.com/browse/publisher/de-agostini-uk-ltd-99u/) lists 57 Windows entries. |
| At the Playground | 29 | [Issue 1](https://www.myabandonware.com/game/learning-land-1-at-the-playground-qvc) offers English, Spanish and Russian-labelled Windows downloads. |
| Aprendilandia · Aprendilândia | 0 each | [Spanish credits](https://www.doblajevideojuegos.es/fichajuego/aprendilandia) describe 32 CDs. [Portuguese credits](https://digicartaz.com/jogos/29-aprendilandia.html) identify a Portugal release in 2001. |
| Przyjaciele z Krainy Wiedzy · Krainy Wiedzy · Przyjaciele-z-Krainy-Wiedzy · KrainyWiedzy | 0 each | [Polish and English issue index](https://dubbingpedia.pl/w/index.php?title=Przyjaciele_z_Krainy_Wiedzy&oldid=243372) lists Polish titles for issues 1–52 and English titles for 1–58. |
| Страна знаний · strana znaniy · strana znanij · страна-знаний · strana-znanii · страназнаний | 0 each | [Russian series and issue index](https://www.toybytoy.com/game/Country_knowledge_Deagostini) covers 52 discs. [Issue 1 magazine](https://djvu.online/file/fgWGhGEPPI52m) identifies De Agostini Russia. |
| Gioco e Imparo · Imparo Giocando · GiocoEImparo · ImparoGiocando | 0 each | [Italian credits](https://www.antoniogenna.net/doppiaggio/multimedia/imparogiocando.htm) describe 58 issues. [The collection catalogue](https://archive.org/details/giocoeimparo-collezione) reports the change of name at issue 8. |
| Χώρα των Γνώσεων · Chora ton Gnoseon | 0 each | [Greek 24](https://archive.org/details/learning-land-24) and [Greek 42](https://archive.org/details/learning-land-42) pair localized titles with Learning Land image filenames. |

### Results screened out

[Archived discs](https://archive.org/details/learning-land-russian), [a release-name index](https://github.com/Caprico1/Minerva-archive-ids/blob/71b757dbb0c5f150d548000c6b4605f504684a1a/markdown-files/Minerva_Myrient_-_Redump_-_IBM_-_PC_compatible_-_A.torrent-ids.md) and [gameplay footage](https://www.youtube.com/watch?v=oB8FWtW4cFE) provide preservation or comparison evidence. None demonstrates newly implemented gameplay. The release-name index lists a Portuguese issue 1 rerelease and Spanish rereleases of 4, 11, 13 and 16. Verify any such variants against the actual files.

The following name collisions had different characters, subject matter or structure.

- [Learning Land!](https://github.com/davidgmattson-coder/learning-land/blob/main/index.html) teaches tracing and spelling. [Magic Learning Land](https://github.com/bikrant9599/Magic-Learning-Land/blob/main/metadata.json) covers a modern school curriculum. [Learning.land](https://github.com/Mariaa5379/Learning.land) focuses on animal words. [Hailey’s Learning Land](https://github.com/pdavies88/haileys-learning-land) is a collection of 21 mobile games.
- [Apriendilandia-SG](https://github.com/LuisM45/Apriendilandia-SG/blob/b9d7eef033287f6ec12b6faee5609a7e728a788e/scenes/main_menu.tscn) is about Ecuador’s regions. [Proyecto-demo](https://github.com/Wsm-naranjo/proyecto-demo/blob/544d50e133d66458536869819295ae05824bf6ab/index.html) is an educational site with Libi as a guide.
- A Russian title match, [Страна знаний · Большая экспедиция](https://github.com/popovdv86-gif/file-Users-dmitrypopov-Documents-Codex-2026-10-15-new-chat-4-outputs-strana-znaniy-index.html/blob/main/index.html), describes a school platformer for grades 1–5.
- GitHub reported [gioco_e_imparo](https://github.com/ginoktc/gioco_e_imparo) as an empty repository. The two Greek code matches were entries for a video playlist in [a Kodi add-on](https://github.com/PhatDatPQ/GM/blob/013f8243e8ac134ebc0477644cf8f14dcdb751c4/addons/plugin.video.AliveGR/resources/lib/indexers/kids.py) and a duplicate.

## Issue labels

[en-ru-titles.json](en-ru-titles.json) indexes 162 catalogue headings for topic matching. The 58 English, 52 Polish and 52 Russian records are bibliographic leads. They establish neither local availability nor the actual language of a specific image. Each record links to its source. Use the actual files and their audio to decide which regional issues are present.

- English 1–18 use My Abandonware subtitles. [English 57](https://bookle.co.za/product/learning-land-issue-57-on-the-stage-deagostini-editorial-team/) has independent evidence of a magazine and PC CD-ROM despite the gap in the My Abandonware catalogue. The other English entries and all Polish entries use the Dubbingpedia table. English 29 is provisionally normalized to “Sue's New Tooth” because the table prints “Now” where the Polish, Russian and [Greek](https://archive.org/details/29_20261031) titles indicate a new tooth. Verify spelling against the English disc.
- The Russian titles follow the ToyByToy issue list. Keep the similar names for issues 3 and 44 distinct. Their English counterparts are the funfair and theme park respectively. Polish and Russian coverage beyond 52 cannot be inferred from English numbering. Specials outside the numbered series need separate evidence.

## Reusable tools and limits

No game files were executed and no game decompilation or port was attempted in this search.

1. **Authorware.** [Sembiance/dexvert at a9fe8564](https://github.com/Sembiance/dexvert/tree/a9fe8564c2e0b1aae1631529debc871bd0f6c6e9/bin/vibeExtract/authorware) includes a [Python extractor](https://github.com/Sembiance/dexvert/blob/a9fe8564c2e0b1aae1631529debc871bd0f6c6e9/bin/vibeExtract/authorware/authorware.py), [format notes](https://github.com/Sembiance/dexvert/blob/a9fe8564c2e0b1aae1631529debc871bd0f6c6e9/bin/vibeExtract/authorware/authorware.txt#L428-L488), animation and display-list readers. Recommended for comparison against the issue 49 pair **after acquisition**. The project claims support for ACRS, PCRS and appended Windows data. Its [exit codes](https://github.com/Sembiance/dexvert/blob/a9fe8564c2e0b1aae1631529debc871bd0f6c6e9/bin/vibeExtract/authorware/authorware.txt#L338-L347) allow unresolved binary entries even on success. Use `--deep` for raw data and manifests. Account separately for script decoding, control flow, links to libraries and actual player behavior. The [root license](https://github.com/Sembiance/dexvert/blob/a9fe8564c2e0b1aae1631529debc871bd0f6c6e9/LICENSE) is the Unlicense with third-party overrides. Preserve the [Unicode mapping notice](https://github.com/Sembiance/dexvert/blob/a9fe8564c2e0b1aae1631529debc871bd0f6c6e9/bin/vibeExtract/authorware/authorware_symbol.py#L1-L17).
2. **File identification.** [TrID’s index](https://www.mark0.net/soft-trid-deflist.html) distinguishes the four signatures below. Its terminology for PCRS differs from dexvert’s. The dexvert notes do not document ALIB or PLIB handling. Check container layout and linkage from the original player before assigning a role to any extension. [Flashpoint](https://flashpointarchive.org/datahub/Authorware_Curation) excludes desktop Authorware applications from its web-player curation workflow.
3. **Flash.** Confirmed the pinned Ruffle [SWF reader](https://github.com/ruffle-rs/ruffle/blob/532277c23df471aaa4a0c7709e7a25f45bc53836/swf/src/read.rs#L30-L81), [AVM1 module](https://github.com/ruffle-rs/ruffle/blob/532277c23df471aaa4a0c7709e7a25f45bc53836/core/src/avm1.rs) and [MIT OR Apache-2.0 workspace declaration](https://github.com/ruffle-rs/ruffle/blob/532277c23df471aaa4a0c7709e7a25f45bc53836/Cargo.toml#L49-L52). Compare SWF tag order, timing, input and dispatch when Flash content is identified. The Authorware host’s own callbacks and state still need tracing.
4. **Director.** [ProjectorRays](https://github.com/ProjectorRays/ProjectorRays) (MPL-2.0) targets Director movies, casts and Lingo. [DirPlayer](https://github.com/igorlira/dirplayer-rs) (GPL-3.0) is a Shockwave emulator. Compare them only where actual Director content exists. [Quackster/dirapi](https://github.com/Quackster/dirapi#license) is a research reference with an explicit proprietary-code caveat in its README. A driver filename alone establishes no particular authored runtime.

| Authorware filename family | First eight bytes in the TrID signature |
| --- | --- |
| [A5L](https://github.com/digipres/digipres.github.io/blob/a94ad492780f717ae2b3157b6e61f6ac5bd7b86f/_sources/registries/trid/triddefs_xml/defs/a/a4l.trid.xml) | `414C4942BEB3B6BD` (ALIB) |
| [A5E](https://github.com/digipres/digipres.github.io/blob/a94ad492780f717ae2b3157b6e61f6ac5bd7b86f/_sources/registries/trid/triddefs_xml/defs/a/a4e.trid.xml) | `504C4942AFB3B6BD` (PLIB) |
| [A5P](https://github.com/digipres/digipres.github.io/blob/a94ad492780f717ae2b3157b6e61f6ac5bd7b86f/_sources/registries/trid/triddefs_xml/defs/a/a4p.trid.xml) | `41435253BEBCADAC` (ACRS) |
| [A5R](https://github.com/digipres/digipres.github.io/blob/a94ad492780f717ae2b3157b6e61f6ac5bd7b86f/_sources/registries/trid/triddefs_xml/defs/a/a4r.trid.xml) | `50435253AFBCADAC` (PCRS) |

### Local references inspected

Paths below are relative to the parent Rebuilds directory. Hashes identify the versions inspected. No sibling files were changed.

| File | Reuse candidate and limits | SHA-256 |
| --- | --- | --- |
| `A2 Racer 4/tools/recomp/build.py` | Study translation from a Ghidra function inventory and Wasm helper generation. The original executable path, patches and addresses belong to that game. | `9c5205989e7026571826250d708bfde2ca9b10d25e0a49a182ba5647be36c094` |
| `RedCat Kleuter - In de Supermarkt (2000, PC)/tools/recomp/build.py` | Prefer its module inventory, address relocation, export roots and code map as a multi-module reference. The four-module Director 6.5 list is specific to RedCat. | `c6c21251f0cb563562523d039a9de83aa4cb58dbe32ccc3fffd103f0784c556e` |
| `Maisy's Playhouse (1999)/source/host/vfs.js` | Study path handling and RangeReader. The default cache holds 48 blocks of 256 KiB with up to four-block read-ahead. Account for shared backing buffers and each open reader when measuring memory. | `3e00212b881842dd3f1ffaaa771ae484306f4a321452d7b2c7c2b751355c0f04` |
