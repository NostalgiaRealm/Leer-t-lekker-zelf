// Read-only compatibility paths for the original MPrint layouts. Everything
// remains inside this release's virtual drives, including older author paths.
const shortNames = {
  17: { T17_PRINT: 'T17PRINT', T17_NUMBERS: 'T17NUMBE' },
  19: { T19_PRINTING: 'T19PRINT', T19_TRAIN: 'T19TRAIN',
        B19_PRINTOUT: 'B19PRINT', B19_ANIMALS: 'B19ANIMA',
        S19_PRINTING: 'S19PRINT', S19_RECIPE: 'S19RECIP' },
  43: { B43_PRINTOUT: 'B43PRINT' },
};

function alias(vfs, path, source) {
  if (!source?.readOnly || !source.reader || vfs.stat(path)) return;
  vfs.mount(path, source.size, source.reader);
}

// Original MPF files specify both full build-time image names and search
// folders. Discover them on the first read of a report, never at game startup.
// The report bytes read by the game and by verification remain identical.
function layoutReader(vfs, reader, size, bitmaps) {
  let checked = false;
  return {
    read(pos, count, dest, off = 0) {
      if (!checked && count) {
        const bytes = new Uint8Array(size);
        reader.read(0, size, bytes);
        const text = String.fromCharCode(...bytes);
        for (const line of text.split(/[\r\n]+/)) {
          const field = /^(IMAGEFILE|IMAGEFILELOCATION)=(C:\\[^:]+)$/i.exec(line.trim());
          if (!field) continue;
          const name = field[2].toUpperCase();
          const parts = name.slice(3).split('\\');
          if (parts.length < 3 || parts.length > 4 ||
              !parts.every(s => /^[A-Z0-9!_][A-Z0-9!_ .]{0,62}[A-Z0-9_]$/.test(s)) ||
              /^(WINDOWS|TEMP|PROGRAM FILES|USERS|DOCUMENTS AND SETTINGS)$/.test(parts[0])) continue;
          const leaf = parts.at(-1);
          if (field[1].toUpperCase() === 'IMAGEFILE' && bitmaps.has(leaf)) {
            alias(vfs, name, vfs.stat('D:\\' + leaf));
          } else if (leaf === 'IMAGES' && field[1].toUpperCase() === 'IMAGEFILELOCATION') {
            for (const base of bitmaps) alias(vfs, name + '\\' + base, vfs.stat('D:\\IMAGES\\' + base));
          }
        }
        checked = true;
      }
      reader.read(pos, count, dest, off);
    },
  };
}

// The two Russian discs have all five original BMPs and the script bindings,
// but lack the three referenced MPFs. Use the landscape dimensions and region
// syntax from T11_print.mpf, fitting the image to its original aspect ratio.
// tMsBeginRegion and tMsSetVariable still choose the data in the native DLL.
function report(imageNames, height, certificate = false) {
  const regions = imageNames.map((name, i) => 'RC' + (i + 2));
  const top = Math.floor((800 - height) / 2);
  const lines = [
    '[RSTYLES]', 'RR0=REPORTSTYLE', '', '[RR0]',
    'REPORTWIDTH=8.00', 'REPORTHEIGHT=10.00', 'PAPERWIDTH=8.50', 'PAPERHEIGHT=11.00',
    'PLACELEFT=0.25', 'PLACETOP=0.50', 'ORIENTATION=1', 'BORDERSTYLE=0',
    'BORDERTHICKNESS=2', 'BORDERCOLOR=0', 'BORDERLINETYPE=0',
    'IMAGEFILELOCATION=', 'RTFFILELOCATION=RTFS', 'GRIDVALUE=0', '',
    '[STYLES]', 'RS0=LABELSTYLE', '', '[RS0]', 'STYLENAME=DEFAULTSTYLE',
    'STYLE=0', 'SIZE=28', 'COLOR=0', 'NAME=Arial', 'CHARSET=204', 'ALIGNMENT=CENTER', '',
    '[REPORT]', 'RC1=FIXEDREGION', '', '[RC1]', 'NAME=MainRegion', 'LEFT=0', 'TOP=0',
    'WIDTH=1002', 'HEIGHT=800', 'PARENT=REPORT', 'BORDERSTYLE=0',
    'BORDERTHICKNESS=0', 'BORDERCOLOR=0', 'BORDERLINESTYLE=0',
    'ABSOLUTE=0', 'MAINREGION=1', '', '[MainRegion]',
    ...regions.map(section => section + '=IMAGEREGION'),
  ];
  // The recipe script assigns the same *selected* bitmap to all three names.
  // Keep the regions coincident, as in the multi-choice story template.
  for (const [i, name] of imageNames.entries()) {
    lines.push('', '[' + regions[i] + ']', 'NAME=' + name, 'LEFT=21', 'TOP=' + top,
               'WIDTH=960', 'HEIGHT=' + height, 'PARENT=MainRegion', 'IMAGEFILE=DYNAMIC',
               'SIZING=2', 'FILELOCATION=');
  }
  if (certificate) {
    // M02 begins the nested image region before setting the player's name.
    lines.push('', '[M02_Certificate]', 'RC3=VARIABLE', '', '[RC3]', 'NAME=Name',
               'LEFT=100', 'TOP=338', 'WIDTH=760', 'HEIGHT=70', 'PARENT=M02_Certificate',
               'VARTYPE=string', 'STYLE=DEFAULTSTYLE', 'ALIGNMENT=CENTER');
  }
  lines.push('', '[ASSOCIATIONS]', ...imageNames.map(name => name + '='), '');
  return new TextEncoder().encode(lines.join('\r\n'));
}

export function mountPrintFiles(vfs, profile) {
  const bitmaps = new Set();
  const templates = [];
  for (const {path} of profile.files) {
    if (/^D:\\(?:IMAGES\\)?[^\\]+\.BMP$/i.test(path)) bitmaps.add(path.split('\\').at(-1).toUpperCase());
    if (/^D:\\[^\\]+\.MPF$/i.test(path)) templates.push(path);
  }
  if (!bitmaps.size) return;
  for (const path of templates) {
    const file = vfs.stat(path);
    if (file?.reader && file.size <= 4096) {
      file.reader = layoutReader(vfs, file.reader, file.size, bitmaps);
    }
  }
  // Only the Dutch discs with shortened directory entries need these names.
  if (profile.language === 'nl') {
    for (const [long, short] of Object.entries(shortNames[profile.issue] || {})) {
      for (const ext of ['.BMP', '.MPF']) {
        const file = vfs.stat('D:\\' + short + ext);
        if (!file) continue;
        if (ext === '.BMP') bitmaps.add(long + ext);
        alias(vfs, 'D:\\' + long + ext, file);
      }
    }
  }
  for (const name of bitmaps) {
    const root = 'D:\\' + name;
    const sub = 'D:\\IMAGES\\' + name;
    alias(vfs, root, vfs.stat(sub));
    alias(vfs, sub, vfs.stat(root));
  }
  if (profile.language !== 'ru') return;
  function missing(name, fields, height, certificate = false) {
    const path = 'D:\\' + name + '.mpf';
    if (!vfs.stat(path)) vfs.add(path, report(fields, height, certificate), {readOnly: true});
  }
  if (profile.id === 262) {
    if ([1, 2, 3].every(n => bitmaps.has('T02_RECIPE' + n + '.BMP'))) {
      missing('T02_printing', ['T02_recipe1', 'T02_recipe2', 'T02_recipe3'], 630);
    }
    if (bitmaps.has('M02_CERTIF.BMP')) missing('M02_printing', ['M02_Certificate'], 629, true);
  } else if (profile.id === 263 && bitmaps.has('S03_CERTIFICATE.BMP')) {
    missing('S03_printing', ['S03_certificate'], 615);
  }
}
