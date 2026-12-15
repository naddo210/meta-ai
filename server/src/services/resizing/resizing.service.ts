import sharp from 'sharp';
import { AppError } from '../../utils/timeout.js';
import {
  getExtensionForFormat,
  getMimeForFormat,
  type SupportedFormat,
  validateUploadedImage,
} from '../../utils/fileSignature.js';

export type ResizeFitMode = 'contain' | 'cover' | 'fill' | 'inside' | 'outside';
export type ResizeOutputFormat = 'original' | 'jpeg' | 'png' | 'webp' | 'avif';

export interface ResizeOptions {
  width?: number;
  height?: number;
  percentage?: number;
  fit?: ResizeFitMode;
  position?: 'center' | 'top' | 'bottom' | 'left' | 'right' | 'entropy' | 'attention';
  backgroundColor?: string;
  withoutEnlargement?: boolean;
  outputFormat?: ResizeOutputFormat;
  quality?: number;
}

export interface ResizeResult {
  buffer: Buffer;
  format: Exclude<SupportedFormat, 'gif' | 'svg'>;
  mimeType: string;
  extension: string;
  originalSize: number;
  outputSize: number;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
}

function normalizeBg(bg?: string): string {
  if (bg && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(bg.trim())) {
    return bg.trim();
  }
  return '#ffffff';
}

export async function resizeImage(
  inputBuffer: Buffer,
  originalName: string,
  declaredMime: string | undefined,
  opts: ResizeOptions,
): Promise<ResizeResult> {
  const validated = await validateUploadedImage(inputBuffer, originalName, declaredMime, [
    'jpeg',
    'png',
    'webp',
    'avif',
    'tiff',
    'gif',
  ]);

  const oriented = await sharp(inputBuffer, { failOn: 'error', limitInputPixels: 100_000_000 })
    .rotate()
    .metadata();
  const origW = oriented.width ?? validated.width ?? 1;
  const origH = oriented.height ?? validated.height ?? 1;

  let targetW = opts.width;
  let targetH = opts.height;

  if (opts.percentage && opts.percentage > 0) {
    const ratio = opts.percentage / 100;
    targetW = Math.max(1, Math.round(origW * ratio));
    targetH = Math.max(1, Math.round(origH * ratio));
  }

  if (!targetW && !targetH) {
    throw new AppError('Specify target width, height, or percentage.', 400, 'MISSING_DIMENSIONS');
  }

  if ((targetW && targetW > 12000) || (targetH && targetH > 12000)) {
    throw new AppError('Requested output dimensions exceed 12,000px safety limit.', 400, 'DIMENSION_LIMIT');
  }

  const bg = normalizeBg(opts.backgroundColor);
  const fit = opts.fit ?? 'inside';
  const quality = Math.min(100, Math.max(1, Math.round(opts.quality ?? 88)));

  let outFmt: Exclude<SupportedFormat, 'gif' | 'svg'>;
  if (!opts.outputFormat || opts.outputFormat === 'original') {
    outFmt = validated.format === 'gif' ? 'webp' : (validated.format as Exclude<SupportedFormat, 'gif' | 'svg'>);
  } else {
    outFmt = opts.outputFormat;
  }

  let pipeline = sharp(inputBuffer, { failOn: 'error', limitInputPixels: 100_000_000 })
    .rotate()
    .resize({
      width: targetW,
      height: targetH,
      fit,
      position: opts.position ?? 'center',
      background: bg,
      withoutEnlargement: opts.withoutEnlargement ?? false,
    });

  if (outFmt === 'jpeg' && validated.hasAlpha) {
    pipeline = pipeline.flatten({ background: bg });
  }

  switch (outFmt) {
    case 'jpeg':
      pipeline = pipeline.jpeg({ quality, mozjpeg: true });
      break;
    case 'png':
      pipeline = pipeline.png({ compressionLevel: 9 });
      break;
    case 'webp':
      pipeline = pipeline.webp({ quality, effort: 5 });
      break;
    case 'avif':
      pipeline = pipeline.avif({ quality, effort: 4 });
      break;
    case 'tiff':
      pipeline = pipeline.tiff({ compression: 'lzw', quality });
      break;
  }

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

  return {
    buffer: data,
    format: outFmt,
    mimeType: getMimeForFormat(outFmt),
    extension: getExtensionForFormat(outFmt),
    originalSize: inputBuffer.length,
    outputSize: data.length,
    originalWidth: origW,
    originalHeight: origH,
    outputWidth: info.width,
    outputHeight: info.height,
  };
}
