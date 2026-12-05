#!/usr/bin/env node
// The source photo the Edit profile checks give the dialog (portal-shell/avatar-upload and others): a 640x480
// JPEG carrying an EXIF segment with GPS data. The picture is drawn on a canvas in the bundled Chromium
// (headless) and encoded there; jpeg.mjs then puts the EXIF GPS segment in. The checks make it at run time with
// the runner's browser, so no image is kept in git. To look at it, write it to a file from the repo root:
//
//   node scripts/conventions/fixtures/make-exif-photo.mjs <out.jpg>
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { withExifGps, jpegFacts } from './jpeg.mjs';

// `browser`: a launched Playwright browser. Resolves the photo's bytes.
export async function makeExifPhoto(browser) {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    const b64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 640; c.height = 480;
      const g = c.getContext('2d');
      g.fillStyle = '#2c4673'; g.fillRect(0, 0, 640, 480);
      g.fillStyle = '#e0a48d'; g.beginPath(); g.arc(320, 200, 120, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#5db872'; g.fillRect(0, 380, 640, 100);
      return c.toDataURL('image/jpeg', 0.9).split(',')[1];
    });
    const photo = withExifGps(Buffer.from(b64, 'base64'));
    const facts = jpegFacts(photo);
    if (!facts.exif || !facts.gps || facts.width !== 640 || facts.height !== 480) throw new Error(`the EXIF photo came out wrong: ${JSON.stringify(facts)}`);
    return photo;
  } finally {
    await ctx.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) { console.error('usage: node scripts/conventions/fixtures/make-exif-photo.mjs <out.jpg>'); process.exit(2); }
  const browser = await chromium.launch({ headless: true });
  try {
    const photo = await makeExifPhoto(browser);
    await writeFile(out, photo);
    console.log(`wrote ${out} (${photo.length} bytes, 640x480, EXIF GPS)`);
  } finally {
    await browser.close();
  }
}
