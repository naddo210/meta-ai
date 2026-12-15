import path from 'node:path';
import sharp from 'sharp';
import { AppError } from './timeout.js';

export type SupportedFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'tiff' | 'svg';

const FORMAT_MIME_MAP: Record<SupportedFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  tiff: 'image/tiff',
  svg: 'image/svg+xml',
};

const EXT_TO_FORMAT: Record<string, SupportedFormat> = {
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.png': 'png',
  '.webp': 'webp',
  '.avif': 'avif',
  '.gif': 'gif',
  '.tif': 'tiff',
  '.tiff': 'tiff',
  '.svg': 'svg',
};

export function getMimeForFormat(format: SupportedFormat): string {
  return FORMAT_MIME_MAP[format];
}

export function getExtensionForFormat(format: SupportedFormat): string {
  return format === 'jpeg' ? 'jpg' : format;
}

export function detectMagicFormat(buffer: Buffer): SupportedFormat | null {
  if (buffer.length < 4) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // GIF: GIF87a / GIF89a
  const ascii6 = buffer.subarray(0, 6).toString('ascii');
  if (ascii6 === 'GIF87a' || ascii6 === 'GIF89a') {
    return 'gif';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  // TIFF: II*\0 or MM\0*
  if (
    (buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
    (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a)
  ) {
    return 'tiff';
  }

  // AVIF / HEIF ISO BMFF ftyp box
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brandWindow = buffer.subarray(8, Math.min(buffer.length, 64)).toString('ascii');
    if (brandWindow.includes('avif') || brandWindow.includes('avis')) {
      return 'avif';
    }
  }

  // SVG: text XML check
  const sample = buffer
    .subarray(0, Math.min(buffer.length, 4096))
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (
    sample.startsWith('<svg') ||
    (sample.startsWith('<?xml') && sample.includes('<svg')) ||
    (sample.startsWith('<!--') && sample.includes('<svg'))
  ) {
    return 'svg';
  }

  return null;
}

export function sanitizeSvgContent(rawSvg: string): string {
  const trimmed = rawSvg.replace(/^\uFEFF/, '').trim();
  if (!/<svg[\s>]/i.test(trimmed) || !/<\/svg\s*>|\/>/i.test(trimmed)) {
    throw new AppError('Invalid SVG markup: missing root <svg> element.', 400, 'INVALID_SVG');
  }

  // Strip dangerous active content vectors before serving or optimizing.
  return trimmed
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, '');
}

export interface ValidatedImage {
  format: SupportedFormat;
  mimeType: string;
  width?: number;
  height?: number;
  hasAlpha?: boolean;
  channels?: number;
}

export async function validateUploadedImage(
  buffer: Buffer,
  originalName: string,
  declaredMime?: string,
  allowedFormats?: SupportedFormat[],
): Promise<ValidatedImage> {
  if (!buffer || buffer.length === 0) {
    throw new AppError('Uploaded file is empty.', 400, 'EMPTY_FILE');
  }

  const ext = path.extname(originalName).toLowerCase();
  if (ext && !EXT_TO_FORMAT[ext]) {
    throw new AppError(`Unsupported file extension "${ext}".`, 400, 'UNSUPPORTED_EXTENSION');
  }

  const detected = detectMagicFormat(buffer);
  if (!detected) {
    throw new AppError(
      'Unable to verify image file signature. File may be corrupted or unsupported.',
      400,
      'INVALID_SIGNATURE',
    );
  }

  if (allowedFormats && !allowedFormats.includes(detected)) {
    throw new AppError(
      `Format "${detected}" is not supported for this operation.`,
      400,
      'UNSUPPORTED_FORMAT',
    );
  }

  // Allow generic octet-stream from fetch/curl/Blob edge cases, but reject clearly mismatched non-image MIME types.
  if (
    declaredMime &&
    declaredMime !== 'application/octet-stream' &&
    !declaredMime.startsWith('image/')
  ) {
    throw new AppError('Invalid MIME type for image upload.', 400, 'INVALID_MIME');
  }

  if (detected === 'svg') {
    const text = buffer.toString('utf8');
    sanitizeSvgContent(text);
    return {
      format: 'svg',
      mimeType: 'image/svg+xml',
      hasAlpha: true,
    };
  }

  try {
    const meta = await sharp(buffer, { failOn: 'error', limitInputPixels: 100_000_000 }).metadata();
    if (!meta.width || !meta.height) {
      throw new AppError('Malformed image: missing pixel dimensions.', 400, 'MALFORMED_IMAGE');
    }
    const sharpFmt = meta.format === 'heif' ? 'avif' : (meta.format as SupportedFormat | undefined);
    if (sharpFmt && sharpFmt !== detected && !(sharpFmt === 'jpeg' && detected === 'jpeg')) {
      throw new AppError('Image container does not match verified signature.', 400, 'FORMAT_MISMATCH');
    }
    return {
      format: detected,
      mimeType: getMimeForFormat(detected),
      width: meta.width,
      height: meta.height,
      hasAlpha: Boolean(meta.hasAlpha),
      channels: meta.channels,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('Image file is corrupted or malformed.', 400, 'MALFORMED_IMAGE');
  }
}
