// Runtime profiles contain only paths, object digests and interpreted metadata.
import { RangeReader, normalizePath } from '../host/vfs.js';
import { beachSound, toolbarPages } from './toolbar-pages.js';
import { mountPrintFiles } from './print-files.js';

export function checkProfile(profile) {
  if (profile?.schema !== 1 || !Array.isArray(profile.files) ||
      !/^[a-zA-Z0-9-]+-[0-9a-f]{64}$/.test(profile.saveKey)) throw new Error('Invalid release profile');
  const seen = new Set();
  for (const file of profile.files) {
    const key = normalizePath(file.path);
    if (!/^[0-9a-f]{64}$/.test(file.sha256) ||
        file.object !== file.sha256.slice(0, 2) + '/' + file.sha256 ||
        !Number.isSafeInteger(file.size) || file.size < 0 ||
        !file.path.startsWith('D:\\') || key !== file.path.toUpperCase() ||
        seen.has(key)) throw new Error('Invalid CD file descriptor');
    seen.add(key);
  }
  if (!profile.files.some(f => f.path === profile.player && f.sha256 === profile.player_sha256)) {
    throw new Error('Player missing from CD map');
  }
}

// Greek issue 44 ships English future-tense lines for the fourth picture.
// The Greek present lines describe the right action. Insert the same actor's
// "θα" from 0360 between "δεν" and the verb. Both joins are at zero crossings.
// These three CD recordings are mono 22050 Hz signed PCM with 44-byte headers.
function greekFuture(vfs, profile, readers) {
  function voice(number, hash) {
    const path = 'D:\\AUDIO\\M44_' + number + '.WAV';
    const file = profile.files.find(f => f.path.toUpperCase() === path);
    if (file?.sha256 !== hash) throw new Error('Unexpected Greek prompt ' + number);
    return file;
  }
  const word = voice('0360','41212474512784bcfc5faf9e45b8443d7d69808f88d4c3030e0dca7e1b535743');
  const start = 28118, end = 35201, gap = 550;
  const extra = (end - start + gap) * 2;
  function insert(target, base, sample) {
    const size = base.size + extra;
    let data;
    vfs.mount(target.path, size, {
      read(pos, count, dst, off = 0) {
        if (!data) {
          const buf = new Uint8Array(size);
          const cut = 44 + 2 * sample;
          const source = readers.get(base.sha256);
          source.read(0, cut, buf);
          readers.get(word.sha256).read(44 + 2 * start, 2 * (end - start), buf, cut);
          source.read(cut, base.size - cut, buf, cut + extra);
          const header = new DataView(buf.buffer);
          header.setUint32(4, size - 8, true);
          header.setUint32(40, size - 44, true);
          data = buf;
        }
        dst.set(data.subarray(pos, pos + count), off);
      },
    });
  }
  insert(voice('0420','5dd0f55d66093d7de8b3017540c984f7e9183ef05bd8ac6a2fd34f58d67d8560'),
         voice('0410','dc7898a78f9172c424da9895c172f4e0ea9bb762498961c03dffe00367137f18'),32905);
  insert(voice('0660','0fcf39757b6df37976110c361ed3e883c947abf41334601d5bc942e8f9b22514'),
         voice('0650','a94bf2fb159c8bc1ebf4120573470a1337f804a0b4e4f8b2c7168f5bb3cef982'),35835);
}

export function mountRelease(vfs, profile, readRange, options = {}) {
  checkProfile(profile);
  const { guest = false, saves = [], onPersist = null,
          blockSize = 128 * 1024, maxBlocks = 96 } = options;
  const blocks = new Map();
  const readers = new Map();
  const savePaths = new Set();
  const started = Date.now();
  vfs.drives.D.serial = Number.parseInt(profile.player_sha256.slice(0, 8), 16);
  vfs.drives.D.label = profile.volume || '';
  for (const file of profile.files) {
    let reader = readers.get(file.sha256);
    if (!reader) {
      reader = new RangeReader(file.size, (off, len) => readRange(file, off, len),
                               blockSize, maxBlocks, blocks, file.sha256);
      readers.set(file.sha256, reader);
    }
    vfs.mount(file.path, file.size, reader);
  }
  if (profile.player_sha256 === '81c6435ccda32be30f3571a9cd23f1c340c6fad67b381d071bd8ecc6fd74f27f')
    greekFuture(vfs, profile, readers);

  // The standalone Dutch kitchen asks for 0371 when selecting the
  // microwave. The collection script requests 0372 for the same item.
  // Both pressings contain only the identical 0372 recording.
  if (profile.id === 372) {
    const path = 'D:\\AUDIO\\S05_0371.WAV';
    const voice = profile.files.find(f => f.path.toUpperCase() === 'D:\\AUDIO\\S05_0372.WAV');
    if (!vfs.stat(path) && voice?.sha256 === '014822f41d3b6d94b71c4ef19e2dd20297126ed909f5155775bbcf7be823ef85') {
      vfs.mount(path, voice.size, readers.get(voice.sha256));
    }
  }

  // The Dutch lunchbox activity asks for two missing prompts when
  // there is more food to pack. Reuse Sue's two local equivalents.
  if (profile.issue === 16 && profile.language === 'nl' && [329, 498].includes(profile.id)) {
    for (const [missing, local, digest] of [
      ['0136', '0132', '4c73a8108685076409c6f85ee7af425d673224da932b7c9804effe145849b327'],
      ['0137', '0135', '2008c4e4d3f057d84bbf124e7331403de11c503f015664dd8f002d305b7ab3ab'],
    ]) {
      const prefix = 'D:\\AUDIO\\S16_';
      const source = profile.files.find(f => f.path.toUpperCase() === prefix + local + '.WAV');
      const target = prefix + missing + '.WAV';
      if (source?.sha256 === digest && !vfs.stat(target))
        vfs.mount(target, source.size, readers.get(source.sha256));
    }
  }

  // Both Dutch 26 pressings have a zero-frame 0620 voice file. Tim
  // waits indefinitely after a correct answer if that praise is chosen.
  // Use "Heel goed" from the same random group. Keep CD bytes intact.
  if (profile.issue === 26 && profile.language === 'nl') {
    const broken = profile.files.find(f => f.path.toUpperCase() === 'D:\\AUDIO\\T26_0620.WAV');
    const praise = profile.files.find(f => f.path.toUpperCase() === 'D:\\AUDIO\\T26_0600.WAV');
    if (broken?.sha256 === '93050be136c617f8d77071028116c39f7c94bd37dc16902617a5dce867c979b4' &&
        praise?.sha256 === 'd6a045dccae5d9eb5bc32b01602f906e8f6c601199d6a25602247a78410b4aa8') {
      vfs.mount(broken.path, praise.size, readers.get(praise.sha256));
    }
  }

  // The aircraft exercise asks for 0770 + 5 * (distance - 1).
  // Nine pressings store "28 kilometres" as 0950 instead of 0905.
  if (profile.issue === 28) {
    const source = profile.files.find(f => f.path.toUpperCase() === 'D:\\AUDIO\\T28_0950.WAV');
    const target = 'D:\\AUDIO\\T28_0905.WAV';
    const expected = {
      nl: '620d4ee624d497b1b19dc74ef7a8b50b8a9e6c7acf54b4e2aea586f4089e95f0',
      es: 'e3f4d320e8cf36e8744f3abc223e74ffc149986ceda388478327130aa19fe8ab',
      el: '34a3c4f07c63e629aed7dfc0512ffd3bef37837e5513db08a2dd667c231164d4',
      ru: 'd1ba68f5787c0d3985d2505fad70146e7d7b1606dac73e07df4f3fe1515b3726'
    }[profile.language];
    if (source && source.sha256 === expected && !vfs.stat(target)) {
      vfs.mount(target, source.size, readers.get(source.sha256));
    }
  }

  // The Dutch lift randomly selects one of three equivalent stop
  // instructions. Both pressings are missing the third recording.
  if (profile.issue === 31 && profile.language === 'nl') {
    const stop = profile.files.find(f => f.path.toUpperCase() === 'D:\\AUDIO\\T31_0750.WAV');
    const target = 'D:\\AUDIO\\T31_0755.WAV';
    if (stop?.sha256 === 'ca7bd98f7dda9983a1ca2a9cd345a04857498758abf205fec241415e37ba36f4' &&
        !vfs.stat(target)) vfs.mount(target, stop.size, readers.get(stop.sha256));
  }

  // The castle's arch prompt uses its group title for the first
  // recording, then requests 0340 separately. The tower group has
  // both child cues already, so its group title must stay silent.
  if (profile.issue === 32) {
    const arch = profile.files.find(f => f.path.toUpperCase() === 'D:\\AUDIO\\T32_0330.WAV');
    const target = 'D:\\AUDIO\\T32_0330-40.WAV';
    if (arch && !vfs.stat(target)) vfs.mount(target, arch.size, readers.get(arch.sha256));
  }

  // Some issue 33 clue buttons switch from Audio to Audio\F33 mid-game.
  // Expose the local voice files there too, sharing the same read-only blocks.
  if (profile.issue === 33) {
    for (const file of profile.files) {
      if (!/^D:\\AUDIO\\F33_\d{4}\.WAV$/i.test(file.path)) continue;
      const alias = 'D:\\AUDIO\\F33\\' + file.path.slice(9);
      if (!vfs.stat(alias)) vfs.mount(alias, file.size, readers.get(file.sha256));
    }
  }

  // The Italian sound library searches the disc root when the original
  // authoring path is unavailable. Reuse the embedded gulls from issue 24.
  if (profile.id === 155 || profile.id === 195) {
    const path = 'D:\\BYTHESEA_WAV.WAV';
    if (!vfs.stat(path)) vfs.add(path, Uint8Array.from(atob(beachSound), c => c.charCodeAt(0)), { readOnly: true });
  }
  // Apply player-specific control, activity and progress repairs in the
  // guest's view only. Original blocks and the CD cache remain unchanged.
  const overlays = profile.playerPages ?? toolbarPages[profile.player_sha256];
  if (profile.playerFix && !overlays?.length) throw Error('Missing controls for edition '+profile.id);
  if (overlays) {
    const player = vfs.stat(profile.player);
    const original = player.reader;
    const pages = overlays.map(([at, data]) =>
      [at, Uint8Array.from(atob(data), c => c.charCodeAt(0))]);
    player.reader = {
      read(pos, count, dst, off = 0) {
        original.read(pos, count, dst, off);
        for (const [at, data] of pages) {
          const start = Math.max(pos, at);
          const end = Math.min(pos + count, at + data.length);
          if (start < end) dst.set(data.subarray(start - at, end - at), off + start - pos);
        }
      }
    };
  }
  mountPrintFiles(vfs, profile);
  for (const dir of ['C:\\WINDOWS', 'C:\\WINDOWS\\SYSTEM', 'C:\\WINDOWS\\FONTS',
                     'C:\\WINDOWS\\TEMP', 'C:\\TEMP', 'C:\\Program Files']) vfs.mkdir(dir);
  for (const path of profile.savePaths) {
    // The Polish CC: typo is original data. Only valid C: paths can persist.
    if (!/^C:\\/i.test(path)) continue;
    savePaths.add(normalizePath(path));
    vfs.mkdir(path.slice(0, path.lastIndexOf('\\')));
  }
  if (!guest) {
    for (const [path, data] of saves) {
      const key = normalizePath(path);
      if (savePaths.has(key) && data instanceof Uint8Array) {
        vfs.add(key, new Uint8Array(data), { persist: true });
      }
    }
  }
  vfs.onPersist = guest || !onPersist ? null : (path, data) => {
    if (savePaths.has(path)) onPersist(path, data);
  };
  return {
    profile,
    stats() {
      let bytesFetched = 0, requests = 0, filesRead = 0, cachedBytes = 0;
      for (const reader of readers.values()) {
        bytesFetched += reader.bytesFetched;
        requests += reader.requests;
        if (reader.requests) filesRead++;
      }
      for (const block of blocks.values()) cachedBytes += block.byteLength;
      return { bytesFetched, requests, filesRead, cachedBytes, cachedBlocks: blocks.size,
               maxBytes: blockSize * maxBlocks, elapsedMs: Date.now() - started };
    },
    close() {
      vfs.onClose?.();
      vfs.flushAll();
      vfs.onPersist = null;
      blocks.clear();
    }
  };
}
