// A JPEG read as its marker segments, for the checks that look inside an uploaded photo: which segments it has
// (APP1 is where EXIF and its GPS data live) and its size from the frame header. Pure: bytes in, facts out.
//
// A JPEG is SOI (FFD8), then segments `FF <marker> <length:2> <payload>`, until SOS (FFDA), after which the
// entropy-coded image runs to EOI. Only the segments before SOS are read.
export function jpegFacts(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return { jpeg: false, markers: [], width: 0, height: 0, exif: false, gps: false };
  const markers = [];
  let width = 0, height = 0, exif = false, gps = false;
  for (let i = 2; i + 4 <= buf.length;) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; }   // fill byte
    markers.push(marker);
    if (marker === 0xd9 || marker === 0xda) break;   // EOI, or SOS: the image data follows
    const len = buf.readUInt16BE(i + 2);
    const payload = buf.subarray(i + 4, i + 2 + len);
    // SOF0..SOF15 but DHT (C4), JPG (C8) and DAC (CC): precision, height, width.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) { height = payload.readUInt16BE(1); width = payload.readUInt16BE(3); }
    if (marker === 0xe1 && payload.subarray(0, 6).toString('latin1') === 'Exif\0\0') { exif = true; gps = gps || hasGpsIfd(payload.subarray(6)); }
    i += 2 + len;
  }
  return { jpeg: true, markers, width, height, exif, gps };
}

// Does a TIFF block (EXIF's body) point IFD0 at a GPS IFD (tag 0x8825)?
function hasGpsIfd(tiff) {
  if (tiff.length < 8) return false;
  const be = tiff.toString('latin1', 0, 2) === 'MM';
  const u16 = (o) => (be ? tiff.readUInt16BE(o) : tiff.readUInt16LE(o));
  const u32 = (o) => (be ? tiff.readUInt32BE(o) : tiff.readUInt32LE(o));
  const ifd = u32(4);
  if (ifd + 2 > tiff.length) return false;
  const n = u16(ifd);
  for (let k = 0; k < n; k++) if (u16(ifd + 2 + k * 12) === 0x8825) return true;
  return false;
}

// An APP1 EXIF segment holding a GPS IFD (latitude 13°44'30.12" N, longitude 100°31'12" E), big-endian TIFF.
export function exifGpsSegment() {
  const tiff = Buffer.alloc(128);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(0x2a, 2);
  tiff.writeUInt32BE(8, 4);                       // IFD0 at 8
  tiff.writeUInt16BE(1, 8);                       // IFD0: one entry
  entry(tiff, 10, 0x8825, 4, 1, 26);              // GPSInfo -> the GPS IFD at 26
  tiff.writeUInt32BE(0, 22);                      // no next IFD
  tiff.writeUInt16BE(4, 26);                      // GPS IFD: four entries
  entry(tiff, 28, 0x0001, 2, 2, Buffer.from('N\0\0\0', 'latin1'));
  entry(tiff, 40, 0x0002, 5, 3, 80);
  entry(tiff, 52, 0x0003, 2, 2, Buffer.from('E\0\0\0', 'latin1'));
  entry(tiff, 64, 0x0004, 5, 3, 104);
  tiff.writeUInt32BE(0, 76);
  [[13, 1], [44, 1], [3012, 100], [100, 1], [31, 1], [1200, 100]].forEach(([n, d], k) => { tiff.writeUInt32BE(n, 80 + k * 8); tiff.writeUInt32BE(d, 84 + k * 8); });
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}
function entry(tiff, at, tag, type, count, value) {
  tiff.writeUInt16BE(tag, at);
  tiff.writeUInt16BE(type, at + 2);
  tiff.writeUInt32BE(count, at + 4);
  if (Buffer.isBuffer(value)) value.copy(tiff, at + 8); else tiff.writeUInt32BE(value, at + 8);
}

// `jpeg` with the EXIF GPS segment put right after SOI.
export function withExifGps(jpeg) {
  return Buffer.concat([jpeg.subarray(0, 2), exifGpsSegment(), jpeg.subarray(2)]);
}
