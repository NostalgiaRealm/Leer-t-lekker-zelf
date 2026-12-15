import { readFileSync, writeFileSync } from 'node:fs';
import { createGame } from '../../source/host/runtime.js';
import { mountNodeRelease } from '../../source/content/node.js';
import { probeFonts, probePlatform } from './font-probe.mjs';

const root = process.argv[2] || 'work/recomp/all';
const id = Number(process.argv[3] || 483);
const readModule = path => new Uint8Array(readFileSync(root + '/' + path));
const meta = JSON.parse(readFileSync(root + '/' + id + '/game.meta.json'));
const first = meta.modules[0];
const wasm = await WebAssembly.compile(readModule(first.wasm || id + '/game.wasm'));
const codeMap = readModule(first.codeMap || id + '/game.codemap.bin');
const game = await createGame({ wasm, meta, codeMap, platform: probePlatform(), options:{readModule},
                               mount:vfs => mountNodeRelease(vfs,id,{guest:true}) });
try {
  const report = probeFonts(game, true);
  writeFileSync('work/content/fonts.json', JSON.stringify(report, null, 2) + '\n');
} finally { game.drives.close(); }
