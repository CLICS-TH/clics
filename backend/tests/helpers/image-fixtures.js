// Hand-built image headers for the profile-photo tests (#564). Each builds only the bytes the backend's
// content check reads (backend/src/lib/profile.js), so a test states exactly what it sends.

const u16be = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const u32be = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const u32le = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };

function png(width, height) {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    u32be(13), Buffer.from('IHDR', 'latin1'), u32be(width), u32be(height),
    Buffer.from([8, 6, 0, 0, 0]), u32be(0),             // depth, colour type, …, CRC (unchecked)
  ]);
}

const segment = (marker, payload) => Buffer.concat([Buffer.from([0xff, marker]), u16be(payload.length + 2), payload]);

// SOI, JFIF APP0, optional APP1 (EXIF or XMP), SOFn, then SOS, so padding after it is scan data.
function jpeg(width, height, { exif = false, xmp = false, sof = 0xc0 } = {}) {
  const parts = [Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1'))];
  if (exif) parts.push(segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), Buffer.from('MM\0*\0\0\0\x08', 'latin1')])));
  if (xmp) parts.push(segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>', 'latin1')));
  parts.push(segment(sof, Buffer.concat([Buffer.from([8]), u16be(height), u16be(width), Buffer.from([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])])));
  parts.push(segment(0xda, Buffer.from([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])));
  return Buffer.concat(parts);
}

const riff = (chunk, data) => {
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), Buffer.from(chunk, 'latin1'), u32le(data.length), data]);
  return Buffer.concat([Buffer.from('RIFF', 'latin1'), u32le(body.length), body]);
};

function webpVp8(width, height) {
  const w = Buffer.alloc(2); w.writeUInt16LE(width & 0x3fff);
  const h = Buffer.alloc(2); h.writeUInt16LE(height & 0x3fff);
  return riff('VP8 ', Buffer.concat([Buffer.from([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a]), w, h, Buffer.alloc(4)]));
}

function webpVp8l(width, height) {
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  return riff('VP8L', Buffer.concat([Buffer.from([0x2f]), u32le(bits >>> 0), Buffer.alloc(4)]));
}

function webpVp8x(width, height) {
  const canvas = Buffer.alloc(6);
  canvas.writeUIntLE(width - 1, 0, 3);
  canvas.writeUIntLE(height - 1, 3, 3);
  return riff('VP8X', Buffer.concat([Buffer.alloc(4), canvas]));
}

// Pad an image to exactly `size` bytes (zeros after its header).
const padTo = (img, size) => Buffer.concat([img, Buffer.alloc(size - img.length)]);
const b64 = (buf) => buf.toString('base64');

module.exports = { png, jpeg, webpVp8, webpVp8l, webpVp8x, padTo, b64 };
