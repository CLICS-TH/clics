// The profile console's rules (#564): a physician's display name and profile photo. Pure — no I/O — so
// the rules are tested on their own (tests/profile-validation.test.js) and the routes in routes/auth.js
// only store what passes.
//
// The display name is the name the Portal shows its owner. It never reaches the AI (ADR 0017).
// The photo is checked by its CONTENT, never by a declared type: the browser crops it to a square,
// shrinks it and re-encodes it as JPEG (which drops EXIF); the server still checks type, size, sides
// and JPEG EXIF itself, since any client can call the route.

const MAX_DISPLAY_NAME_CODE_POINTS = 60;
const MAX_AVATAR_BYTES = 200 * 1024;
const MAX_AVATAR_SIDE = 512;

// Line breaks and control characters. Checked on the raw input, so a tab or a newline inside a name
// is refused rather than silently trimmed away at the ends.
const FORBIDDEN = /[\p{Cc}\p{Zl}\p{Zp}]/u;

// { ok: true, value: string | null } | { ok: false, code, error }. The Portal shows its own line for each code
// (physician-ui js/api.js SERVER_CODES); `error` is the API's English sentence.
// null, blank or whitespace-only clears the name (the registered name shows again).
function parseDisplayName(input) {
  if (input === null) return { ok: true, value: null };
  if (typeof input !== 'string') return { ok: false, code: 'display_name_invalid', error: 'The display name must be a string or null.' };
  const trimmed = input.trim();
  if (trimmed === '') return { ok: true, value: null };
  if (FORBIDDEN.test(input)) return { ok: false, code: 'display_name_invalid', error: 'The display name cannot contain a line break or a control character.' };
  // Code points, not UTF-16 units: a Thai vowel or tone mark is one code point, an emoji is one too.
  if ([...trimmed].length > MAX_DISPLAY_NAME_CODE_POINTS) return { ok: false, code: 'display_name_too_long', error: `The display name can be at most ${MAX_DISPLAY_NAME_CODE_POINTS} characters.` };
  return { ok: true, value: trimmed };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function detectMime(b) {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// PNG: the IHDR chunk comes first, width and height big-endian at 16 and 20.
function pngInfo(b) {
  if (b.length < 24 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), exif: false };
}

// JPEG: walk the marker segments up to the start of scan. A start-of-frame marker (C0–CF except C4 DHT,
// C8 JPG and CC DAC) carries the size; an APP1 segment whose payload starts "Exif\0\0" is EXIF.
const SOF_EXCLUDED = new Set([0xc4, 0xc8, 0xcc]);
function jpegInfo(b) {
  let pos = 2;
  let size = null;
  let exif = false;
  while (pos < b.length) {
    if (b[pos] !== 0xff) return null;                     // not on a marker: corrupt
    while (pos < b.length && b[pos] === 0xff) pos++;      // fill bytes
    if (pos >= b.length) return null;
    const marker = b[pos++];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // no length
    if (marker === 0xd9 || marker === 0xda) break;        // end of image / start of scan: header is over
    if (pos + 2 > b.length) return null;
    const len = b.readUInt16BE(pos);
    if (len < 2 || pos + len > b.length) return null;
    const payload = b.subarray(pos + 2, pos + len);
    if (marker >= 0xc0 && marker <= 0xcf && !SOF_EXCLUDED.has(marker)) {
      if (payload.length < 5) return null;
      size = { height: payload.readUInt16BE(1), width: payload.readUInt16BE(3) };
    }
    if (marker === 0xe1 && payload.length >= 6 && payload.toString('latin1', 0, 6) === 'Exif\0\0') exif = true;
    pos += len;
  }
  return size ? { ...size, exif } : null;
}

// WebP: the first chunk is VP8 (lossy), VP8L (lossless) or VP8X (extended, canvas size).
function webpInfo(b) {
  if (b.length < 16) return null;
  const chunk = b.toString('latin1', 12, 16);
  if (chunk === 'VP8X') {
    if (b.length < 30) return null;
    return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3), exif: false };
  }
  if (chunk === 'VP8 ') {
    if (b.length < 30 || b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff, exif: false };
  }
  if (chunk === 'VP8L') {
    if (b.length < 25 || b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, exif: false };
  }
  return null;
}

const INFO = { 'image/jpeg': jpegInfo, 'image/png': pngInfo, 'image/webp': webpInfo };

// { ok: true, mime, bytes: Buffer } | { ok: false, code, error }
// Checked in this order: type, size, dimensions, EXIF.
function inspectAvatar(base64) {
  if (typeof base64 !== 'string') return { ok: false, code: 'avatar_type', error: 'The photo must be a JPEG, PNG or WebP image.' };
  const bytes = Buffer.from(base64, 'base64');
  const mime = detectMime(bytes);
  if (!mime) return { ok: false, code: 'avatar_type', error: 'The photo must be a JPEG, PNG or WebP image.' };
  if (bytes.length > MAX_AVATAR_BYTES) return { ok: false, code: 'avatar_too_large', error: `The photo is larger than ${MAX_AVATAR_BYTES / 1024} KB.` };
  const info = INFO[mime](bytes);
  if (!info || !info.width || !info.height) return { ok: false, code: 'avatar_type', error: 'The photo must be a JPEG, PNG or WebP image.' };
  if (info.width > MAX_AVATAR_SIDE || info.height > MAX_AVATAR_SIDE) return { ok: false, code: 'avatar_dimensions', error: `The photo can be at most ${MAX_AVATAR_SIDE} pixels a side.` };
  if (info.exif) return { ok: false, code: 'avatar_exif', error: 'The photo carries EXIF data, which is not accepted.' };
  return { ok: true, mime, bytes };
}

// bytea crosses PostgREST as a hex string, `\x` then two hex digits a byte. Anything else is null.
function byteaToHex(bytes) { return '\\x' + bytes.toString('hex'); }
function byteaFromHex(value) {
  if (typeof value !== 'string' || !value.startsWith('\\x')) return null;
  const hex = value.slice(2);
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
  return Buffer.from(hex, 'hex');
}

module.exports = {
  MAX_DISPLAY_NAME_CODE_POINTS, MAX_AVATAR_BYTES, MAX_AVATAR_SIDE,
  parseDisplayName, inspectAvatar, byteaToHex, byteaFromHex,
};
