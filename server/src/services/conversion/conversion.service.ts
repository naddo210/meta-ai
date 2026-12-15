import sharp from 'sharp';
import { AppError } from '../../utils/timeout.js';
import {
  getExtensionForFormat,
  getMimeForFormat,
  validateUploadedImage,
} from '../../utils/fileSignature.js';

export type ConversionTargetFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'tiff';

export interface ConvertOptions {
  targetFormat: ConversionTargetFormat;
  quality?: number;
  backgroundColor?: string;
  flattenTransparency?: boolean;
  stripMetadata?: boolean;
}

export interface ConvertResult {
  buffer: Buffer;
  sourceFormat: string;
  targetFormat: ConversionTargetFormat;
  mimeType: string;
  extension: string;
  originalSize: number;
  outputSize: number;
  width: number;
  height: number;
  hadAlpha: boolean;
  flattenedTransparency: boolean;
  verifiedFormat: string;
}

function normalizeBg(bg?: string): string {
  if (bg && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(bg.trim())) {
    return bg.trim();
  }
  return '#ffffff';
}

export async function convertImageFormat(
  inputBuffer: Buffer,
  originalName: string,
  declaredMime: string | undefined,
  opts: ConvertOptions,
): Promise<ConvertResult> {
  const validated = await validateUploadedImage(inputBuffer, originalName, declaredMime, [
    'jpeg',
    'png',
    'webp',
    'avif',
    'tiff',
    'gif',
    'svg',
  ]);

  const quality = Math.min(100, Math.max(1, Math.round(opts.quality ?? 85)));
  const bg = normalizeBg(opts.backgroundColor);
  const stripMetadata = opts.stripMetadata ?? false;

  // Rasterize SVG at sharp default or clean density if converting SVG -> raster
  let pipeline =
    validated.format === 'svg'
      ? sharp(inputBuffer, { density: 144, limitInputPixels: 100_000_000 })
      : sharp(inputBuffer, { failOn: 'error', limitInputPixels: 100_000_000 }).rotate();

  const needsFlatten =
    Boolean(validated.hasAlpha) &&
    (opts.targetFormat === 'jpeg' || Boolean(opts.flattenTransparency));

  if (needsFlatten) {
    pipeline = pipeline.flatten({ background: bg });
  }

  if (!stripMetadata && validated.format !== 'svg') {
    pipeline = pipeline.keepMetadata();
  }

  switch (opts.targetFormat) {
    case 'jpeg':
      pipeline = pipeline.jpeg({ quality, mozjpeg: true, progressive: true });
      break;
    case 'png':
      pipeline = pipeline.png({ compressionLevel: 9, adaptiveFiltering: true });
      break;
    case 'webp':
      pipeline = pipeline.webp({ quality, effort: 5 });
      break;
    case 'avif':
      pipeline = pipeline.avif({ quality, effort: 5 });
      break;
    case 'tiff':
      pipeline = pipeline.tiff({ compression: 'lzw', quality });
      break;
    default:
      throw new AppError('Unsupported output format requested.', 400, 'UNSUPPORTED_TARGET');
  }

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

  // Verify the generated output format independently via Sharp metadata
  const verified = await sharp(data).metadata();
  const verifiedFormat = verified.format === 'heif' ? 'avif' : (verified.format ?? info.format);
  if (verifiedFormat !== opts.targetFormat) {
    throw new AppError(
      `Output format verification failed: expected ${opts.targetFormat}, got ${verifiedFormat}.`,
      500,
      'FORMAT_VERIFICATION_FAILED',
    );
  }

  return {
    buffer: data,
    sourceFormat: validated.format,
    targetFormat: opts.targetFormat,
    mimeType: getMimeForFormat(opts.targetFormat),
    extension: getExtensionForFormat(opts.targetFormat),
    originalSize: inputBuffer.length,
    outputSize: data.length,
    width: info.width,
    height: info.height,
    hadAlpha: Boolean(validated.hasAlpha),
    flattenedTransparency: needsFlatten,
    verifiedFormat,
  };
}
