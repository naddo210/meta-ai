import JSZip from 'jszip';
import sharp from 'sharp';
import { validateUploadedImage } from '../../utils/fileSignature.js';
import { sanitizeBaseName } from '../../utils/filename.js';

export interface FaviconAsset {
  filename: string;
  width: number;
  height: number;
  mimeType: string;
  size: number;
  buffer: Buffer;
}

export interface FaviconPackageResult {
  zipBuffer: Buffer;
  assets: Array<Omit<FaviconAsset, 'buffer'> & { base64: string }>;
  htmlSnippet: string;
  webManifest: string;
}

function buildIcoBuffer(pngFrames: Array<{ width: number; height: number; buffer: Buffer }>): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 = ICO
  header.writeUInt16LE(pngFrames.length, 4);

  const dirSize = pngFrames.length * 16;
  let offset = 6 + dirSize;
  const dirEntries: Buffer[] = [];

  for (const frame of pngFrames) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(frame.width >= 256 ? 0 : frame.width, 0);
    entry.writeUInt8(frame.height >= 256 ? 0 : frame.height, 1);
    entry.writeUInt8(0, 2); // color palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(frame.buffer.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += frame.buffer.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngFrames.map((f) => f.buffer)]);
}

const PNG_SPECS = [
  { filename: 'favicon-16x16.png', size: 16 },
  { filename: 'favicon-32x32.png', size: 32 },
  { filename: 'favicon-48x48.png', size: 48 },
  { filename: 'apple-touch-icon.png', size: 180 },
  { filename: 'android-chrome-192x192.png', size: 192 },
  { filename: 'android-chrome-512x512.png', size: 512 },
];

export async function generateFaviconPackage(
  inputBuffer: Buffer,
  originalName: string,
  declaredMime: string | undefined,
  appName = 'PixelForge App',
  themeColor = '#0f172a',
): Promise<FaviconPackageResult> {
  const validated = await validateUploadedImage(inputBuffer, originalName, declaredMime, [
    'svg',
    'png',
    'jpeg',
    'webp',
  ]);

  const safeName = sanitizeBaseName(appName, 'PixelForge App').replace(/-/g, ' ');

  const renderPng = async (size: number): Promise<Buffer> => {
    const base =
      validated.format === 'svg'
        ? sharp(inputBuffer, { density: 384, limitInputPixels: 100_000_000 })
        : sharp(inputBuffer, { failOn: 'error', limitInputPixels: 100_000_000 }).rotate();

    return base
      .resize(size, size, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png({ compressionLevel: 9 })
      .toBuffer();
  };

  const pngAssets: FaviconAsset[] = await Promise.all(
    PNG_SPECS.map(async (spec) => {
      const buf = await renderPng(spec.size);
      return {
        filename: spec.filename,
        width: spec.size,
        height: spec.size,
        mimeType: 'image/png',
        size: buf.length,
        buffer: buf,
      };
    }),
  );

  const icoFrames = pngAssets
    .filter((a) => a.width === 16 || a.width === 32 || a.width === 48)
    .map((a) => ({ width: a.width, height: a.height, buffer: a.buffer }));

  const icoBuffer = buildIcoBuffer(icoFrames);
  const icoAsset: FaviconAsset = {
    filename: 'favicon.ico',
    width: 48,
    height: 48,
    mimeType: 'image/x-icon',
    size: icoBuffer.length,
    buffer: icoBuffer,
  };

  const allAssets = [icoAsset, ...pngAssets];

  const manifestObj = {
    name: safeName,
    short_name: safeName.slice(0, 12),
    icons: [
      { src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    theme_color: themeColor,
    background_color: '#ffffff',
    display: 'standalone',
  };
  const webManifest = JSON.stringify(manifestObj, null, 2);

  const htmlSnippet = [
    `<link rel="icon" href="/favicon.ico" sizes="any" />`,
    `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />`,
    `<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />`,
    `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />`,
    `<link rel="manifest" href="/site.webmanifest" />`,
    `<meta name="theme-color" content="${themeColor}" />`,
  ].join('\n');

  const zip = new JSZip();
  for (const asset of allAssets) {
    zip.file(asset.filename, asset.buffer);
  }
  zip.file('site.webmanifest', webManifest);
  zip.file('favicon-snippet.html', htmlSnippet);

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    zipBuffer,
    assets: allAssets.map(({ buffer, ...meta }) => ({
      ...meta,
      base64: buffer.toString('base64'),
    })),
    htmlSnippet,
    webManifest,
  };
}
