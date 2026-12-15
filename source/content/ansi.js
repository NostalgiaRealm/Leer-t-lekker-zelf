// Single-byte Windows case conversions. Greek final sigma must not be inferred
// from word context. Native title hashes use character-by-character CharLowerA.
const cache = new Map();

export function createAnsi(codepage = 1252) {
  if (!Number.isInteger(codepage) || codepage < 1250 || codepage > 1253) {
    throw new RangeError('Unsupported Authorware code page ' + codepage);
  }
  if (cache.has(codepage)) return cache.get(codepage);
  const decoder = new TextDecoder('windows-' + codepage);
  const chars = Array.from({ length: 256 }, (_, b) => {
    const ch = decoder.decode(Uint8Array.of(b));
    // Preserve otherwise undefined bytes across a read/write round trip.
    return ch === '\ufffd' ? String.fromCharCode(0xf700 + b) : ch;
  });
  const byChar = new Map(chars.map((ch, i) => [ch, i]));
  const upper = Uint8Array.from(chars, (s, i) => byChar.get(s.toUpperCase()) ?? i);
  const lower = Uint8Array.from(chars, (s, i) => byChar.get(s.toLowerCase()) ?? i);
  const api = {
    codepage,
    decode(bytes) {
      let text = decoder.decode(bytes);
      if (text.includes('\ufffd')) {
        text = '';
        for (const byte of bytes) text += chars[byte];
      }
      return text;
    },
    encode(text) {
      const out = new Uint8Array(text.length);
      let i = 0;
      for (const ch of text) out[i++] = byChar.get(ch) ?? 63;
      return out.subarray(0, i);
    },
    upper: (byte) => upper[byte & 255],
    lower: (byte) => lower[byte & 255],
    char: (byte) => chars[byte & 255],
    byte: (ch) => byChar.get(ch) ?? 63,
  };
  cache.set(codepage, api);
  return api;
}
