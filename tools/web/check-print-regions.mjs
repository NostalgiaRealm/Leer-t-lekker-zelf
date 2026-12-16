// Run from the project root. No CD, printer, network or user profile required.
import assert from 'node:assert/strict';
import { installGdi32 } from '../../source/host/gdi32.js';

function setup(issue) {
  const calls = {}, events = [];
  const screen = {
    width: 640, height: 480,
    pixels: new Uint8Array(640 * 480), palette: new Uint32Array(256)
  };
  const host = {
    screen, vfs: {}, profile: { issue },
    printPage: (_, name, page) => events.push(page),
    printJob: phase => events.push(phase)
  };
  installGdi32({ view: { getUint32: () => 1 }, cstr: () => 'APW Print', api(name, count, fn) { calls[name.split('!')[1]] = fn; } }, host);
  function open(doc = 0, ink = false) {
    // Use a tiny page for testing document ownership independently of paper size.
    const surface = { kind: 'print', w: 4, h: 4, data: new Uint8Array(64) };
    const dc = host.newDC(surface, { printer: true });
    assert.equal(calls.StartDocA(dc, doc), 1);
    assert.equal(calls.StartPage(dc), 1);
    if (ink) surface.data[0] = 0;
    return dc;
  }
  return { host, calls, events, open };
}

for (const [issue, x, w, h] of [[22, 500, 320, 420], [24, 310, 430, 470], [24, 310, 500, 440]]) {
  const { host, calls } = setup(issue);
  const screen = host.screenSurface;
  const src = host.newDC(screen);
  for (let i = 0; i < screen.data.length; i++) screen.data[i] = 1 + (i % 7);
  const before = screen.data.slice();
  const bitmap = {
    kind: 'ddb8', w, h, stride: w, bpp: 8, topDown: true,
    colors: screen.colors, data: new Uint8Array(w * h)
  };
  const dst = host.newDC(bitmap);
  const copy = () => calls.BitBlt(dst, 0, 0, w, h, src, x, 170, 0xCC0020);
  assert.equal(copy(), 1);
  let errors = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const sx = x - 180 + i;
    const mask = issue === 22 && sx >= 549 && sx < 590 && j >= 4 && j < 45;
    const expected = mask ? 0xFFFFFF : screen.colors[before[j * 640 + sx]];
    if (bitmap.colors[bitmap.data[j * w + i]] !== expected) errors++;
  }
  assert.equal(errors, 0);
  assert.deepEqual(screen.data, before);
  host.profile.issue = 1;
  bitmap.data.fill(0);
  copy();
  assert.equal(bitmap.data[0], before[170 * 640 + x]);
  assert.equal(bitmap.data.at(-1), 0);
}

for (const issue of [24, 41]) {
  const { calls, events, open } = setup(issue);
  for (let pass = 0; pass < 2; pass++) {
    events.length = 0;
    const wrapper = open(), inner = open();
    calls.EndPage(inner);
    calls.EndDoc(inner);
    if (issue === 41) {
      assert.deepEqual(events, ['start', 1]);
      calls.EndPage(wrapper);
      calls.EndDoc(wrapper);
    }
    assert.deepEqual(events, ['start', 1, 'end']);
    calls.DeleteDC(inner);
    calls.DeleteDC(wrapper);
    assert.deepEqual(events, ['start', 1, 'end']);
  }
  events.length = 0;
  const first = open();
  calls.EndPage(first);
  calls.StartPage(first);
  calls.EndPage(first);
  calls.EndDoc(first);
  assert.deepEqual(events, ['start', 1, 2, 'end']);
  events.length = 0;
  calls.AbortDoc(open());
  assert.deepEqual(events, ['start', 'abort']);
}
for (const [issue, language, ink] of [[6, 'it', false], [6, 'nl', false], [6, 'it', true], [7, 'it', false]]) {
  const { host, calls, events, open } = setup(issue);
  host.profile.language = language;
  const wrapper = open(1, ink);
  calls.EndPage(wrapper);
  calls.EndDoc(wrapper);
  const card = open(0, true);
  calls.EndPage(card);
  calls.EndDoc(card);
  const skip = issue === 6 && language === 'it' && !ink;
  assert.deepEqual(events, ['start', ...(skip ? [] : [1]), 'end', 'start', 1, 'end']);
}
console.log('Screen crops, lock removal, unchanged display, two prints, nested documents, Italian postcard, multi-page and abort checks passed.');
