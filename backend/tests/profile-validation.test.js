// The profile console's rules (#564 API contract): display name and profile photo, by content.
// Fixtures are hand-built byte headers — no binary files — so each test states exactly what it sends.
const {
  parseDisplayName, inspectAvatar, byteaToHex, byteaFromHex, MAX_AVATAR_BYTES,
} = require('../src/lib/profile');
const { png, jpeg, webpVp8, webpVp8l, webpVp8x, padTo, b64 } = require('./helpers/image-fixtures');

describe('parseDisplayName', () => {
  test('a name is trimmed and stored', () => {
    expect(parseDisplayName('  Dr. Somchai  ')).toEqual({ ok: true, value: 'Dr. Somchai' });
  });

  test('60 code points is accepted, 61 is display_name_too_long', () => {
    expect(parseDisplayName('a'.repeat(60))).toEqual({ ok: true, value: 'a'.repeat(60) });
    expect(parseDisplayName('a'.repeat(61))).toMatchObject({ ok: false, code: 'display_name_too_long' });
  });

  test('the limit counts code points after trimming', () => {
    expect(parseDisplayName(`   ${'a'.repeat(60)}   `)).toEqual({ ok: true, value: 'a'.repeat(60) });
  });

  test('a Thai name with vowels and tone marks counts by code points', () => {
    // "นายแพทย์ผู้เชี่ยวชาญ" carries above/below vowels and tone marks, each its own code point.
    const unit = 'นายแพทย์ผู้เชี่ยวชาญ';
    const cps = [...unit].length;
    expect(cps).toBe(20);
    const sixty = unit.repeat(3);                  // 60 code points
    expect([...sixty].length).toBe(60);
    // Longer than 60 in UTF-8 bytes (Thai is 3 bytes a code point), so a byte count would refuse it.
    expect(Buffer.byteLength(sixty, 'utf8')).toBe(180);
    expect(parseDisplayName(sixty)).toEqual({ ok: true, value: sixty });
    expect(parseDisplayName(sixty + 'ก')).toMatchObject({ ok: false, code: 'display_name_too_long' });
  });

  test('characters outside the BMP count once each, not as two UTF-16 units', () => {
    const emoji = '😀'.repeat(60);                 // 120 UTF-16 units, 60 code points
    expect(emoji.length).toBe(120);
    expect(parseDisplayName(emoji)).toEqual({ ok: true, value: emoji });
    expect(parseDisplayName(emoji + '😀')).toMatchObject({ ok: false, code: 'display_name_too_long' });
  });

  test.each([
    ['a line feed', 'Somchai\nJaidee'],
    ['a carriage return', 'Somchai\rJaidee'],
    ['a tab', 'Somchai\tJaidee'],
    ['a NUL', 'Som\u0000chai'],
    ['DEL', 'Som\u007fchai'],
    ['a C1 control', 'Som\u0085chai'],
    ['a line separator', 'Som chai'],
    ['a paragraph separator', 'Som chai'],
    ['a trailing newline', 'Somchai\n'],
  ])('%s is display_name_invalid', (_label, name) => {
    expect(parseDisplayName(name)).toMatchObject({ ok: false, code: 'display_name_invalid' });
  });

  test.each([
    ['null', null],
    ['empty', ''],
    ['spaces', '    '],
    ['ideographic and no-break spaces', '　  '],
  ])('%s clears the name to null', (_label, input) => {
    expect(parseDisplayName(input)).toEqual({ ok: true, value: null });
  });

  test.each([
    ['missing', undefined], ['a number', 42], ['an object', { name: 'x' }], ['an array', ['x']], ['a boolean', true],
  ])('%s is display_name_invalid', (_label, input) => {
    expect(parseDisplayName(input)).toMatchObject({ ok: false, code: 'display_name_invalid' });
  });
});

describe('inspectAvatar: detection by content', () => {
  test('a PNG is accepted with no type hint at all', () => {
    const r = inspectAvatar(b64(png(256, 256)));
    expect(r.ok).toBe(true);
    expect(r.mime).toBe('image/png');
    expect(r.bytes.equals(png(256, 256))).toBe(true);
  });

  test('a JPEG without EXIF is accepted', () => {
    expect(inspectAvatar(b64(jpeg(256, 256)))).toMatchObject({ ok: true, mime: 'image/jpeg' });
  });

  test('a progressive JPEG (SOF2) is read too', () => {
    expect(inspectAvatar(b64(jpeg(300, 200, { sof: 0xc2 })))).toMatchObject({ ok: true, mime: 'image/jpeg' });
  });

  test.each([
    ['VP8', webpVp8], ['VP8L', webpVp8l], ['VP8X', webpVp8x],
  ])('a WebP (%s) is accepted', (_label, make) => {
    expect(inspectAvatar(b64(make(256, 256)))).toMatchObject({ ok: true, mime: 'image/webp' });
  });

  test('a text file is avatar_type', () => {
    expect(inspectAvatar(b64(Buffer.from('hello, this is not an image\n')))).toMatchObject({ ok: false, code: 'avatar_type' });
  });

  test('a GIF is avatar_type', () => {
    expect(inspectAvatar(b64(Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1')))).toMatchObject({ ok: false, code: 'avatar_type' });
  });

  test('a data: URL prefix is not stripped, so the bytes are not an image', () => {
    expect(inspectAvatar(`data:image/png;base64,${b64(png(10, 10))}`)).toMatchObject({ ok: false, code: 'avatar_type' });
  });

  test.each([['null', null], ['a number', 1], ['missing', undefined], ['an object', {}]])('%s is avatar_type', (_l, v) => {
    expect(inspectAvatar(v)).toMatchObject({ ok: false, code: 'avatar_type' });
  });

  test('a PNG signature with no IHDR (dimensions unreadable) is avatar_type', () => {
    expect(inspectAvatar(b64(png(10, 10).subarray(0, 12)))).toMatchObject({ ok: false, code: 'avatar_type' });
  });

  test('a JPEG with no start-of-frame is avatar_type', () => {
    const noSof = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]);
    expect(inspectAvatar(b64(noSof))).toMatchObject({ ok: false, code: 'avatar_type' });
  });
});

describe('inspectAvatar: size, dimensions, EXIF', () => {
  test('200 KB decoded is accepted, one byte more is avatar_too_large', () => {
    expect(MAX_AVATAR_BYTES).toBe(200 * 1024);
    for (const make of [png, jpeg]) {
      expect(inspectAvatar(b64(padTo(make(64, 64), MAX_AVATAR_BYTES))).ok).toBe(true);
      expect(inspectAvatar(b64(padTo(make(64, 64), MAX_AVATAR_BYTES + 1)))).toMatchObject({ ok: false, code: 'avatar_too_large' });
    }
  });

  test.each([
    ['PNG', png], ['JPEG', jpeg], ['WebP VP8', webpVp8], ['WebP VP8L', webpVp8l], ['WebP VP8X', webpVp8x],
  ])('%s: 512 px a side is accepted, 513 either way is avatar_dimensions', (_label, make) => {
    expect(inspectAvatar(b64(make(512, 512))).ok).toBe(true);
    expect(inspectAvatar(b64(make(513, 512)))).toMatchObject({ ok: false, code: 'avatar_dimensions' });
    expect(inspectAvatar(b64(make(512, 513)))).toMatchObject({ ok: false, code: 'avatar_dimensions' });
  });

  test('a JPEG carrying an EXIF segment is avatar_exif', () => {
    expect(inspectAvatar(b64(jpeg(256, 256, { exif: true })))).toMatchObject({ ok: false, code: 'avatar_exif' });
  });

  test('an APP1 segment that is not EXIF (XMP) is accepted', () => {
    expect(inspectAvatar(b64(jpeg(256, 256, { xmp: true })))).toMatchObject({ ok: true });
  });

  test('the order is type, size, dimensions, EXIF', () => {
    // Too large AND too wide AND EXIF: size wins.
    expect(inspectAvatar(b64(padTo(jpeg(900, 900, { exif: true }), MAX_AVATAR_BYTES + 1))).code).toBe('avatar_too_large');
    // Too wide AND EXIF: dimensions win.
    expect(inspectAvatar(b64(jpeg(900, 900, { exif: true }))).code).toBe('avatar_dimensions');
  });
});

describe('bytea hex', () => {
  test('round-trips through the PostgREST hex form', () => {
    const bytes = png(3, 4);
    const hex = byteaToHex(bytes);
    expect(hex.startsWith('\\x')).toBe(true);
    expect(byteaFromHex(hex).equals(bytes)).toBe(true);
  });

  test.each([['not hex', '\\xzz'], ['odd length', '\\xabc'], ['no prefix', 'abcd'], ['not a string', 7]])(
    '%s is null', (_l, v) => { expect(byteaFromHex(v)).toBeNull(); });
});
