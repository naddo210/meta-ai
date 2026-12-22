import fs from 'node:fs/promises';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import JSZip from 'jszip';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeExifTool } from './services/metadata/metadata.service.js';

const app = createApp();

function parseResultHeader(res: request.Response): Record<string, any> {
  const raw = res.headers['x-pixelforge-result'];
  expect(raw).toBeTruthy();
  return JSON.parse(Buffer.from(String(raw), 'base64').toString('utf8'));
}

async function makeNoiseJpeg(width = 640, height = 420): Promise<Buffer> {
  // Deterministic textured RGB buffer so JPEG/WebP size is realistic (~40-80 KB)
  const channels = 3;
  const raw = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * channels;
      raw[idx] = (x * 13 + y * 7) % 256;
      raw[idx + 1] = (x * 5 + y * 19 + ((x ^ y) & 63)) % 256;
      raw[idx + 2] = (x * 23 + y * 11) % 256;
    }
  }
  return sharp(raw, { raw: { width, height, channels } })
    .jpeg({ quality: 95 })
    .toBuffer();
}

async function makeTransparentPng(width = 240, height = 240): Promise<Buffer> {
  const channels = 4;
  const raw = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * channels;
      const inside = (x - width / 2) ** 2 + (y - height / 2) ** 2 < (width / 3) ** 2;
      raw[idx] = 49;
      raw[idx + 1] = 95;
      raw[idx + 2] = 168;
      raw[idx + 3] = inside ? 255 : 0;
    }
  }
  return sharp(raw, { raw: { width, height, channels } }).png().toBuffer();
}

afterAll(async () => {
  await closeExifTool();
});

describe('PixelForge API', () => {
  it('returns health status without auth on /, /healthz, and /api/health', async () => {
    const rootRes = await request(app).get('/');
    expect(rootRes.status).toBe(200);
    expect(rootRes.body.status).toBe('ok');

    const healthzRes = await request(app).get('/healthz');
    expect(healthzRes.status).toBe(200);
    expect(healthzRes.body.status).toBe('ok');

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('pixelforge-api');
  });

  it('compresses JPEG to 10-15 KB target size', async () => {
    const src = await makeNoiseJpeg(800, 600);
    expect(src.length).toBeGreaterThan(25 * 1024);

    const res = await request(app)
      .post('/api/compress')
      .field('mode', 'target_size')
      .field('targetBytes', String(12 * 1024))
      .field('outputFormat', 'webp')
      .field('allowResize', 'true')
      .attach('file', src, 'photo.jpg');

    expect(res.status).toBe(200);
    const meta = parseResultHeader(res);
    expect(meta.outputSize).toBeLessThanOrEqual(12 * 1024);
    expect(meta.targetReached).toBe(true);
    expect(meta.format).toBe('webp');
    const outMeta = await sharp(res.body).metadata();
    expect(outMeta.format).toBe('webp');
  });

  it('reports warning honestly if tiny target cannot be reached without resize', async () => {
    const src = await makeNoiseJpeg(1000, 800);
    const res = await request(app)
      .post('/api/compress')
      .field('mode', 'target_size')
      .field('targetBytes', String(2 * 1024))
      .field('outputFormat', 'jpeg')
      .field('allowResize', 'false')
      .attach('file', src, 'dense.jpg');

    expect(res.status).toBe(200);
    const meta = parseResultHeader(res);
    expect(meta.targetReached).toBe(false);
    expect(meta.warning).toBeTruthy();
    expect(meta.outputWidth).toBe(1000);
    expect(meta.outputHeight).toBe(800);
  });

  it('supports lossless PNG compression', async () => {
    const png = await makeTransparentPng(256, 256);
    const res = await request(app)
      .post('/api/compress')
      .field('mode', 'lossless')
      .field('outputFormat', 'png')
      .attach('file', png, 'logo.png');

    expect(res.status).toBe(200);
    const meta = parseResultHeader(res);
    expect(meta.format).toBe('png');
    expect(meta.outputWidth).toBe(256);
    expect(meta.outputHeight).toBe(256);
  });

  it('converts transparent PNG to flattened JPEG and to AVIF', async () => {
    const png = await makeTransparentPng(160, 160);

    const jpgRes = await request(app)
      .post('/api/convert')
      .field('targetFormat', 'jpeg')
      .field('backgroundColor', '#f8fafc')
      .attach('file', png, 'icon.png');

    expect(jpgRes.status).toBe(200);
    const jpgMeta = parseResultHeader(jpgRes);
    expect(jpgMeta.verifiedFormat).toBe('jpeg');
    expect(jpgMeta.flattenedTransparency).toBe(true);

    const avifRes = await request(app)
      .post('/api/convert')
      .field('targetFormat', 'avif')
      .field('quality', '60')
      .attach('file', png, 'icon.png');

    expect(avifRes.status).toBe(200);
    const avifMeta = parseResultHeader(avifRes);
    expect(avifMeta.verifiedFormat).toBe('avif');
  });

  it('resizes image accurately', async () => {
    const src = await makeNoiseJpeg(800, 600);
    const res = await request(app)
      .post('/api/resize')
      .field('width', '320')
      .field('height', '180')
      .field('fit', 'cover')
      .field('outputFormat', 'webp')
      .attach('file', src, 'hero.jpg');

    expect(res.status).toBe(200);
    const meta = parseResultHeader(res);
    expect(meta.outputWidth).toBe(320);
    expect(meta.outputHeight).toBe(180);
    const outMeta = await sharp(res.body).metadata();
    expect(outMeta.width).toBe(320);
    expect(outMeta.height).toBe(180);
  });

  it('reads, edits, verifies, and cleans EXIF/IPTC/XMP metadata without modifying dimensions', async () => {
    const src = await makeNoiseJpeg(320, 240);

    const editRes = await request(app)
      .post('/api/metadata/edit')
      .field(
        'metadata',
        JSON.stringify({
          exif: {
            cameraMake: 'Fujifilm',
            cameraModel: 'X-T5',
            gpsLatitude: 19.076,
            gpsLongitude: 72.8777,
          },
          iptc: {
            creator: 'PixelForge Tester',
            copyright: 'CC0 Public Domain',
            keywords: ['architecture', 'mumbai'],
          },
          xmp: {
            author: 'PixelForge Studio',
            title: 'Sunset Facade',
          },
        }),
      )
      .attach('file', src, 'camera.jpg');

    expect(editRes.status).toBe(200);
    expect(editRes.body.verified).toBe(true);
    expect(editRes.body.metadata.exif.cameraMake).toBe('Fujifilm');
    expect(editRes.body.metadata.summary.hasGps).toBe(true);
    expect(editRes.body.metadata.xmp.title).toBe('Sunset Facade');

    const modifiedBuf = Buffer.from(editRes.body.imageBase64, 'base64');

    const readRes = await request(app)
      .post('/api/metadata/read')
      .attach('file', modifiedBuf, 'camera-edited.jpg');

    expect(readRes.status).toBe(200);
    expect(readRes.body.exif.cameraModel).toBe('X-T5');
    expect(readRes.body.iptc.copyright).toBe('CC0 Public Domain');

    const cleanRes = await request(app)
      .post('/api/metadata/clean')
      .field('removeAll', 'true')
      .attach('file', modifiedBuf, 'camera-edited.jpg');

    expect(cleanRes.status).toBe(200);
    expect(cleanRes.body.dimensionsPreserved).toBe(true);
    expect(cleanRes.body.pixelsModified).toBe(false);
    expect(cleanRes.body.after.summary.hasGps).toBe(false);
    expect(cleanRes.body.after.summary.hasCameraInfo).toBe(false);
    expect(cleanRes.body.removedFields.length).toBeGreaterThan(0);
  });

  it('optimizes SVG and strips malicious scripts while preserving viewBox', async () => {
    const dirtySvg = `<!-- comment --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onclick="alert(1)"><script>alert(1)</script><metadata>secret</metadata><rect x="10" y="10" width="80" height="80" fill="#315fa8" /></svg>`;
    const res = await request(app).post('/api/svg/optimize').send({ svg: dirtySvg, filename: 'badge.svg' });

    expect(res.status).toBe(200);
    expect(res.body.optimizedSvg).toContain('viewBox="0 0 100 100"');
    expect(res.body.optimizedSvg).not.toContain('<script');
    expect(res.body.optimizedSvg).not.toContain('onclick');
    expect(res.body.optimizedSize).toBeLessThan(res.body.originalSize);
  });

  it('generates favicon package ZIP containing favicon.ico, PNG sizes, and webmanifest', async () => {
    const logo = await makeTransparentPng(256, 256);
    const res = await request(app)
      .post('/api/favicon/generate')
      .field('appName', 'PixelForge Demo')
      .attach('file', logo, 'logo.png');

    expect(res.status).toBe(200);
    expect(res.body.assets.length).toBe(7);
    expect(res.body.htmlSnippet).toContain('apple-touch-icon.png');
    const zip = await JSZip.loadAsync(Buffer.from(res.body.zipBase64, 'base64'));
    expect(zip.file('favicon.ico')).toBeTruthy();
    expect(zip.file('apple-touch-icon.png')).toBeTruthy();
    expect(zip.file('android-chrome-512x512.png')).toBeTruthy();
    expect(zip.file('site.webmanifest')).toBeTruthy();
  });

  it('processes bulk images into a downloadable ZIP with report', async () => {
    const img1 = await makeNoiseJpeg(300, 200);
    const img2 = await makeTransparentPng(200, 200);

    const res = await request(app)
      .post('/api/bulk/process')
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .field('options', JSON.stringify({ operation: 'convert', convert: { targetFormat: 'webp', quality: 80 } }))
      .attach('files', img1, '../../evil-path/one.jpg')
      .attach('files', img2, 'two.png');

    expect(res.status).toBe(200);
    const meta = parseResultHeader(res);
    expect(meta.completedCount).toBe(2);
    expect(meta.failedCount).toBe(0);
    const zip = await JSZip.loadAsync(res.body);
    expect(zip.file('one.webp')).toBeTruthy();
    expect(zip.file('two.webp')).toBeTruthy();
    expect(zip.file('pixelforge-report.json')).toBeTruthy();
  });

  it('generates SEO filename suggestions', async () => {
    const res = await request(app)
      .post('/api/seo/rename')
      .send({
        items: [
          {
            originalFilename: 'IMG_20261215_001.jpg',
            title: 'Modern Interior Wall Art',
            location: 'Mumbai',
            targetFormat: 'webp',
            width: 1200,
            height: 800,
            fileSize: 95000,
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.suggestions[0].suggestedFilename).toBe('modern-interior-wall-art-mumbai.webp');
  });

  it('rejects spoofed non-image files cleanly', async () => {
    const fake = Buffer.from('not really a jpeg file at all', 'utf8');
    const res = await request(app)
      .post('/api/compress')
      .field('mode', 'smart')
      .attach('file', fake, 'malicious.jpg');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_SIGNATURE');
  });

  it('compresses to strict 10 KB target and supports smart mode', async () => {
    const src = await makeNoiseJpeg(700, 500);
    const targetRes = await request(app)
      .post('/api/compress')
      .field('mode', 'target_size')
      .field('targetBytes', String(10 * 1024))
      .field('outputFormat', 'auto')
      .field('allowResize', 'true')
      .attach('file', src, 'photo10k.jpg');

    expect(targetRes.status).toBe(200);
    const targetMeta = parseResultHeader(targetRes);
    expect(targetMeta.outputSize).toBeLessThanOrEqual(10 * 1024);
    expect(targetMeta.targetReached).toBe(true);

    const smartRes = await request(app)
      .post('/api/compress')
      .field('mode', 'smart')
      .attach('file', src, 'smart.jpg');

    expect(smartRes.status).toBe(200);
    const smartMeta = parseResultHeader(smartRes);
    expect(smartMeta.outputSize).toBeLessThan(src.length);
  });

  it('rejects transparent PNG to JPEG when preserveTransparency=true and converts TIFF roundtrip', async () => {
    const png = await makeTransparentPng(160, 160);
    const rejectRes = await request(app)
      .post('/api/compress')
      .field('mode', 'quality')
      .field('quality', '80')
      .field('outputFormat', 'jpeg')
      .field('preserveTransparency', 'true')
      .attach('file', png, 'alpha.png');

    expect(rejectRes.status).toBe(400);
    expect(rejectRes.body.error.code).toBe('ALPHA_INCOMPATIBLE');

    const tiffRes = await request(app)
      .post('/api/convert')
      .field('targetFormat', 'tiff')
      .attach('file', png, 'alpha.png');

    expect(tiffRes.status).toBe(200);
    const tiffMeta = parseResultHeader(tiffRes);
    expect(tiffMeta.verifiedFormat).toBe('tiff');

    const backToJpg = await request(app)
      .post('/api/convert')
      .field('targetFormat', 'jpeg')
      .field('backgroundColor', '#ffffff')
      .attach('file', tiffRes.body, 'converted.tiff');

    expect(backToJpg.status).toBe(200);
    const backMeta = parseResultHeader(backToJpg);
    expect(backMeta.verifiedFormat).toBe('jpeg');
  });

  it('supports selective GPS-only removal while keeping camera details and leaves zero leftover temp files', async () => {
    const src = await makeNoiseJpeg(300, 220);
    const edited = await request(app)
      .post('/api/metadata/edit')
      .field(
        'metadata',
        JSON.stringify({
          exif: {
            cameraMake: 'Nikon',
            cameraModel: 'Z8',
            gpsLatitude: 37.7749,
            gpsLongitude: -122.4194,
          },
        }),
      )
      .attach('file', src, 'nikon.jpg');

    expect(edited.status).toBe(200);
    const editedBuf = Buffer.from(edited.body.imageBase64, 'base64');

    const cleaned = await request(app)
      .post('/api/metadata/clean')
      .field('removeAll', 'false')
      .field('removeGps', 'true')
      .attach('file', editedBuf, 'nikon.jpg');

    expect(cleaned.status).toBe(200);
    expect(cleaned.body.after.summary.hasGps).toBe(false);
    expect(cleaned.body.after.exif.cameraMake).toBe('Nikon');
    expect(cleaned.body.after.exif.cameraModel).toBe('Z8');

    const leftover = await fs.readdir(env.tmpDir);
    expect(leftover.length).toBe(0);
  });

  it('reads, edits, preserves EXIF, and verifies Content, Author & Copyright, and XMP fields with Unicode and clearing', async () => {
    const base = await makeNoiseJpeg(320, 240);

    // Step 1: Seed image with existing camera EXIF + initial description
    const seeded = await request(app)
      .post('/api/metadata/edit')
      .field(
        'metadata',
        JSON.stringify({
          exif: { cameraMake: 'Leica', cameraModel: 'Q3' },
          content: { description: 'Initial seed caption' },
        }),
      )
      .attach('file', base, 'leica.jpg');
    expect(seeded.status).toBe(200);
    const seededBuf = Buffer.from(seeded.body.imageBase64, 'base64');

    // Step 2: Edit all 3 new sections with multiline text, special chars, and Unicode
    const editRes = await request(app)
      .post('/api/metadata/edit')
      .field(
        'metadata',
        JSON.stringify({
          content: {
            description: 'Café façade — Golden hour\nShot on location ★',
            title: 'Sunset Facade — Mumbai',
            keywords: ['architecture', 'café', 'golden-hour', 'mumbai'],
            documentName: 'PF-DOC-2026-001',
            userComment: 'Processed cleanly.\nUnicode note: 日本語 & émoji 🎨',
          },
          authorCopyright: {
            artist: 'Aarav Mehta',
            copyright: '© 2026 Studio PixelForge — All Rights Reserved',
            creator: 'PixelForge Editorial Team',
            usageTerms: 'Editorial use only; attribution required (CC BY-NC 4.0).',
          },
          xmpPanel: {
            creatorTool: 'PixelForge Editor 2.1',
            rating: 5,
            label: 'Approved',
          },
        }),
      )
      .attach('file', seededBuf, 'leica.jpg');

    expect(editRes.status).toBe(200);
    expect(editRes.body.verified).toBe(true);
    expect(editRes.body.rejectedOrUnsupportedFields).toEqual([]);

    const modifiedBuf = Buffer.from(editRes.body.imageBase64, 'base64');

    // Verify pixels/dimensions untouched
    const sharpInfo = await sharp(modifiedBuf).metadata();
    expect(sharpInfo.width).toBe(320);
    expect(sharpInfo.height).toBe(240);

    // Step 3: Reopen downloaded buffer via /api/metadata/read and verify every field + preserved EXIF
    const readRes = await request(app)
      .post('/api/metadata/read')
      .attach('file', modifiedBuf, 'leica-metadata.jpg');

    expect(readRes.status).toBe(200);
    expect(readRes.body.exif.cameraMake).toBe('Leica');
    expect(readRes.body.exif.cameraModel).toBe('Q3');
    expect(readRes.body.content.description).toBe('Café façade — Golden hour\nShot on location ★');
    expect(readRes.body.content.title).toBe('Sunset Facade — Mumbai');
    expect(readRes.body.content.keywords).toEqual(['architecture', 'café', 'golden-hour', 'mumbai']);
    expect(readRes.body.content.documentName).toBe('PF-DOC-2026-001');
    expect(readRes.body.content.userComment).toBe('Processed cleanly.\nUnicode note: 日本語 & émoji 🎨');
    expect(readRes.body.authorCopyright.artist).toBe('Aarav Mehta');
    expect(readRes.body.authorCopyright.copyright).toBe(
      '© 2026 Studio PixelForge — All Rights Reserved',
    );
    expect(readRes.body.authorCopyright.creator).toBe('PixelForge Editorial Team');
    expect(readRes.body.authorCopyright.usageTerms).toBe(
      'Editorial use only; attribution required (CC BY-NC 4.0).',
    );
    expect(readRes.body.xmpPanel.creatorTool).toBe('PixelForge Editor 2.1');
    expect(readRes.body.xmpPanel.rating).toBe(5);
    expect(readRes.body.xmpPanel.label).toBe('Approved');

    // Step 4: Test unrated (0) and field clearing while preserving other fields
    const clearRes = await request(app)
      .post('/api/metadata/edit')
      .field(
        'metadata',
        JSON.stringify({
          content: { title: '', keywords: [] },
          xmpPanel: { rating: 0, label: '' },
        }),
      )
      .attach('file', modifiedBuf, 'leica-metadata.jpg');

    expect(clearRes.status).toBe(200);
    expect(clearRes.body.verified).toBe(true);
    expect(clearRes.body.metadata.content.title).toBeNull();
    expect(clearRes.body.metadata.content.keywords).toEqual([]);
    expect(clearRes.body.metadata.xmpPanel.rating).toBe(0);
    expect(clearRes.body.metadata.xmpPanel.label).toBeNull();
    // Unrelated Content/EXIF remain preserved
    expect(clearRes.body.metadata.content.description).toContain('Café façade');
    expect(clearRes.body.metadata.exif.cameraMake).toBe('Leica');
  });

  it('persists Content, Author & Copyright, and XMP fields across PNG, WebP, AVIF, and TIFF', async () => {
    const basePng = await makeTransparentPng(80, 80);
    const formats: Array<{ ext: string; buf: Buffer }> = [
      { ext: 'png', buf: basePng },
      { ext: 'webp', buf: await sharp(basePng).webp().toBuffer() },
      { ext: 'avif', buf: await sharp(basePng).avif().toBuffer() },
      { ext: 'tiff', buf: await sharp(basePng).tiff().toBuffer() },
    ];

    for (const item of formats) {
      const editRes = await request(app)
        .post('/api/metadata/edit')
        .field(
          'metadata',
          JSON.stringify({
            content: {
              title: `Sample ${item.ext}`,
              keywords: ['vector', item.ext],
              documentName: `DOC-${item.ext}`,
            },
            authorCopyright: {
              artist: 'Test Artist',
              copyright: 'CC0 1.0',
              creator: 'Creator Lab',
              usageTerms: 'Free to share',
            },
            xmpPanel: {
              creatorTool: 'PixelForge',
              rating: 4,
              label: 'Green',
            },
          }),
        )
        .attach('file', item.buf, `sample.${item.ext}`);

      expect(editRes.status).toBe(200);
      expect(editRes.body.verified).toBe(true);
      expect(editRes.body.metadata.content.title).toBe(`Sample ${item.ext}`);
      expect(editRes.body.metadata.content.keywords).toEqual(['vector', item.ext]);
      expect(editRes.body.metadata.content.documentName).toBe(`DOC-${item.ext}`);
      expect(editRes.body.metadata.authorCopyright.artist).toBe('Test Artist');
      expect(editRes.body.metadata.authorCopyright.creator).toBe('Creator Lab');
      expect(editRes.body.metadata.authorCopyright.usageTerms).toBe('Free to share');
      expect(editRes.body.metadata.xmpPanel.rating).toBe(4);
      expect(editRes.body.metadata.xmpPanel.label).toBe('Green');
    }

    const leftover = await fs.readdir(env.tmpDir);
    expect(leftover.length).toBe(0);
  });

  it('achieves strong JPEG MozJPEG 4:2:0 compression in quality mode', async () => {
    const src = await makeNoiseJpeg(800, 600);
    const res = await request(app)
      .post('/api/compress')
      .field('mode', 'quality')
      .field('quality', '74')
      .field('outputFormat', 'jpeg')
      .attach('file', src, 'photo.jpg');

    expect(res.status).toBe(200);
    const meta = parseResultHeader(res);
    expect(meta.format).toBe('jpeg');
    expect(meta.outputSize).toBeLessThan(src.length * 0.6);
  });

  it('bulk edits metadata across multiple images while preserving each image existing EXIF', async () => {
    const base1 = await makeNoiseJpeg(240, 180);
    const base2 = await makeNoiseJpeg(240, 180);

    const seed1 = await request(app)
      .post('/api/metadata/edit')
      .field('metadata', JSON.stringify({ exif: { cameraMake: 'Sony' } }))
      .attach('file', base1, 'one.jpg');
    const seed2 = await request(app)
      .post('/api/metadata/edit')
      .field('metadata', JSON.stringify({ exif: { cameraMake: 'Canon' } }))
      .attach('file', base2, 'two.jpg');

    const buf1 = Buffer.from(seed1.body.imageBase64, 'base64');
    const buf2 = Buffer.from(seed2.body.imageBase64, 'base64');

    const bulkRes = await request(app)
      .post('/api/bulk/process')
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .field(
        'options',
        JSON.stringify({
          operation: 'edit_metadata',
          editMetadata: {
            authorCopyright: {
              artist: 'Batch Photographer',
              copyright: '© 2026 Bulk Studio',
            },
            xmpPanel: {
              rating: 5,
              label: 'Approved',
            },
          },
        }),
      )
      .attach('files', buf1, 'one.jpg')
      .attach('files', buf2, 'two.jpg');

    expect(bulkRes.status).toBe(200);
    const meta = parseResultHeader(bulkRes);
    expect(meta.completedCount).toBe(2);
    expect(meta.failedCount).toBe(0);

    const zip = await JSZip.loadAsync(bulkRes.body);
    const out1 = await zip.file('one.jpg')!.async('nodebuffer');
    const out2 = await zip.file('two.jpg')!.async('nodebuffer');

    const read1 = await request(app).post('/api/metadata/read').attach('file', out1, 'one.jpg');
    const read2 = await request(app).post('/api/metadata/read').attach('file', out2, 'two.jpg');

    expect(read1.body.exif.cameraMake).toBe('Sony');
    expect(read1.body.authorCopyright.artist).toBe('Batch Photographer');
    expect(read1.body.xmpPanel.rating).toBe(5);

    expect(read2.body.exif.cameraMake).toBe('Canon');
    expect(read2.body.authorCopyright.copyright).toBe('© 2026 Bulk Studio');
    expect(read2.body.xmpPanel.label).toBe('Approved');
  });
});
