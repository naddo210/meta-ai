import sharp from 'sharp';
import { AppError } from '../../utils/timeout.js';
import {
  getExtensionForFormat,
  getMimeForFormat,
  type SupportedFormat,
  validateUploadedImage,
} from '../../utils/fileSignature.js';

export type CompressionMode = 'target_size' | 'quality' | 'smart' | 'lossless';
export type OutputFormatOption = 'auto' | 'jpeg' | 'png' | 'webp' | 'avif';
export type QualityPreset = 'low' | 'balanced' | 'high' | 'custom';

export interface CompressOptions {
  mode: CompressionMode;
  targetBytes?: number;
  quality?: number;
  preset?: QualityPreset;
  outputFormat?: OutputFormatOption;
  allowResize?: boolean;
  preserveTransparency?: boolean;
  backgroundColor?: string;
  stripMetadata?: boolean;
}

export interface CompressResult {
  buffer: Buffer;
  format: Exclude<SupportedFormat, 'gif' | 'tiff' | 'svg'> | 'tiff';
  mimeType: string;
  extension: string;
  originalSize: number;
  outputSize: number;
  bytesSaved: number;
  percentSaved: number;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  qualityUsed: number | null;
  targetReached: boolean | null;
  warning: string | null;
  mode: CompressionMode;
}

type EncodeFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'tiff';

function formatKb(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
    : `${(bytes / 1024).toFixed(1)} KB`;
}

function parseHexColor(color?: string): string {
  if (color && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color.trim())) {
    return color.trim();
  }
  return '#ffffff';
}

function resolveQualityFromPreset(preset?: QualityPreset, quality?: number): number {
  if (preset === 'low') return 45;
  if (preset === 'balanced') return 75;
  if (preset === 'high') return 88;
  return Math.min(100, Math.max(1, Math.round(quality ?? 78)));
}

async function encodeCandidate(
  inputBuffer: Buffer,
  options: {
    format: EncodeFormat;
    quality: number;
    width?: number;
    height?: number;
    flattenBackground?: string;
    lossless?: boolean;
    stripMetadata: boolean;
    effort?: number;
  },
): Promise<{ buffer: Buffer; width: number; height: number }> {
  let pipeline = sharp(inputBuffer, { failOn: 'error', limitInputPixels: 100_000_000 }).rotate();

  if (options.width && options.height) {
    pipeline = pipeline.resize(options.width, options.height, {
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  if (options.flattenBackground) {
    pipeline = pipeline.flatten({ background: options.flattenBackground });
  }

  if (!options.stripMetadata) {
    pipeline = pipeline.keepMetadata();
  }

  const q = Math.min(100, Math.max(1, Math.round(options.quality)));
  const effort = options.effort ?? 4;

  switch (options.format) {
    case 'jpeg':
      pipeline = pipeline.jpeg({
        quality: q,
        mozjpeg: true,
        progressive: true,
        chromaSubsampling: q < 60 ? '4:2:0' : '4:4:4',
      });
      break;
    case 'webp':
      pipeline = pipeline.webp(
        options.lossless
          ? { lossless: true, effort: Math.min(6, effort) }
          : { quality: q, effort: Math.min(6, effort), smartSubsample: true },
      );
      break;
    case 'avif':
      pipeline = pipeline.avif(
        options.lossless
          ? { lossless: true, effort: Math.min(6, effort) }
          : { quality: q, effort: Math.min(6, effort), chromaSubsampling: q < 55 ? '4:2:0' : '4:4:4' },
      );
      break;
    case 'png':
      if (options.lossless) {
        pipeline = pipeline.png({
          compressionLevel: 9,
          adaptiveFiltering: true,
          palette: false,
          effort: 9,
        });
      } else {
        pipeline = pipeline.png({
          compressionLevel: 9,
          palette: true,
          quality: q,
          effort: 8,
        });
      }
      break;
    case 'tiff':
      pipeline = pipeline.tiff({
        compression: options.lossless ? 'lzw' : 'jpeg',
        quality: q,
      });
      break;
  }

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return {
    buffer: data,
    width: info.width,
    height: info.height,
  };
}

export async function compressImage(
  inputBuffer: Buffer,
  originalName: string,
  declaredMime: string | undefined,
  opts: CompressOptions,
): Promise<CompressResult> {
  const validated = await validateUploadedImage(inputBuffer, originalName, declaredMime, [
    'jpeg',
    'png',
    'webp',
    'avif',
    'tiff',
  ]);

  const orientedMeta = await sharp(inputBuffer).rotate().metadata();
  const origW = orientedMeta.width ?? validated.width ?? 1;
  const origH = orientedMeta.height ?? validated.height ?? 1;
  const hasAlpha = Boolean(validated.hasAlpha);
  const stripMetadata = opts.stripMetadata ?? true;
  const preserveTransparency = opts.preserveTransparency ?? true;
  const bg = parseHexColor(opts.backgroundColor);

  const requestedFmt = opts.outputFormat ?? 'auto';
  const sourceFormat = validated.format as EncodeFormat;

  const chooseFlattenBg = (fmt: EncodeFormat): string | undefined => {
    if (!hasAlpha) return undefined;
    if (fmt === 'jpeg') return bg;
    if (!preserveTransparency) return bg;
    return undefined;
  };

  // Validate transparency compatibility when forcing JPEG
  if (hasAlpha && preserveTransparency && requestedFmt === 'jpeg') {
    throw new AppError(
      'JPEG does not support transparency. Disable "Preserve transparency" to flatten with a background color, or choose WebP / AVIF / PNG.',
      400,
      'ALPHA_INCOMPATIBLE',
    );
  }

  const originalSize = inputBuffer.length;

  // MODE D: LOSSLESS
  if (opts.mode === 'lossless') {
    let targetFmt: EncodeFormat;
    if (requestedFmt === 'auto') {
      targetFmt = sourceFormat === 'png' || sourceFormat === 'webp' || sourceFormat === 'avif' || sourceFormat === 'tiff'
        ? sourceFormat
        : 'webp';
    } else if (requestedFmt === 'jpeg') {
      throw new AppError(
        'Lossless compression is supported for PNG, WebP, and AVIF (JPEG is inherently lossy).',
        400,
        'LOSSLESS_UNSUPPORTED',
      );
    } else {
      targetFmt = requestedFmt;
    }

    const candidates: Array<{ fmt: EncodeFormat; buffer: Buffer; width: number; height: number }> = [];
    const primary = await encodeCandidate(inputBuffer, {
      format: targetFmt,
      quality: 100,
      lossless: true,
      stripMetadata,
      flattenBackground: chooseFlattenBg(targetFmt),
      effort: 6,
    });
    candidates.push({ fmt: targetFmt, ...primary });

    // In auto mode on PNG/WebP, compare lossless PNG vs lossless WebP and keep the smaller pixel-identical result.
    if (requestedFmt === 'auto' && (targetFmt === 'png' || targetFmt === 'webp')) {
      const altFmt: EncodeFormat = targetFmt === 'png' ? 'webp' : 'png';
      const alt = await encodeCandidate(inputBuffer, {
        format: altFmt,
        quality: 100,
        lossless: true,
        stripMetadata,
        flattenBackground: chooseFlattenBg(altFmt),
        effort: 6,
      });
      candidates.push({ fmt: altFmt, ...alt });
    }

    candidates.sort((a, b) => a.buffer.length - b.buffer.length);
    const winner = candidates[0];
    const bytesSaved = originalSize - winner.buffer.length;
    const warning =
      winner.buffer.length >= originalSize
        ? 'Input image was already tightly compressed losslessly; minimal or zero further lossless reduction was possible.'
        : null;

    return {
      buffer: winner.buffer,
      format: winner.fmt,
      mimeType: getMimeForFormat(winner.fmt),
      extension: getExtensionForFormat(winner.fmt),
      originalSize,
      outputSize: winner.buffer.length,
      bytesSaved,
      percentSaved: Number(((bytesSaved / originalSize) * 100).toFixed(2)),
      originalWidth: origW,
      originalHeight: origH,
      outputWidth: winner.width,
      outputHeight: winner.height,
      qualityUsed: 100,
      targetReached: null,
      warning,
      mode: opts.mode,
    };
  }

  // MODE B: QUALITY
  if (opts.mode === 'quality') {
    const q = resolveQualityFromPreset(opts.preset, opts.quality);
    const fmt: EncodeFormat =
      requestedFmt === 'auto'
        ? sourceFormat === 'tiff'
          ? 'webp'
          : sourceFormat
        : requestedFmt;

    const result = await encodeCandidate(inputBuffer, {
      format: fmt,
      quality: q,
      stripMetadata,
      flattenBackground: chooseFlattenBg(fmt),
      effort: 5,
    });

    const bytesSaved = originalSize - result.buffer.length;
    const warning =
      result.buffer.length > originalSize
        ? `Output (${formatKb(result.buffer.length)}) is larger than original (${formatKb(originalSize)}) at ${q}% quality. Consider lowering quality or choosing WebP/AVIF.`
        : null;

    return {
      buffer: result.buffer,
      format: fmt,
      mimeType: getMimeForFormat(fmt),
      extension: getExtensionForFormat(fmt),
      originalSize,
      outputSize: result.buffer.length,
      bytesSaved,
      percentSaved: Number(((bytesSaved / originalSize) * 100).toFixed(2)),
      originalWidth: origW,
      originalHeight: origH,
      outputWidth: result.width,
      outputHeight: result.height,
      qualityUsed: q,
      targetReached: null,
      warning,
      mode: opts.mode,
    };
  }

  // MODE C: SMART COMPRESSION
  if (opts.mode === 'smart') {
    const stats = await sharp(inputBuffer).rotate().stats();
    const avgStdev =
      stats.channels.reduce((acc, ch) => acc + ch.stdev, 0) / Math.max(1, stats.channels.length);
    const isComplexPhoto = avgStdev > 42 || origW * origH > 1_200_000;

    const candidateFormats: EncodeFormat[] =
      requestedFmt !== 'auto'
        ? [requestedFmt]
        : hasAlpha && preserveTransparency
          ? avgStdev < 30
            ? ['webp', 'png', 'avif']
            : ['webp', 'avif']
          : isComplexPhoto
            ? ['webp', 'avif', 'jpeg']
            : ['webp', 'jpeg', 'png'];

    const smartQuality = isComplexPhoto ? 76 : 82;
    let maxW = origW;
    let maxH = origH;
    // Smartly constrain ultra-high resolution images (> 3840px) only when massive
    if (opts.allowResize && Math.max(origW, origH) > 3840) {
      const scale = 3840 / Math.max(origW, origH);
      maxW = Math.round(origW * scale);
      maxH = Math.round(origH * scale);
    }

    const trials = await Promise.all(
      candidateFormats.map(async (fmt) => {
        const res = await encodeCandidate(inputBuffer, {
          format: fmt,
          quality: fmt === 'avif' ? Math.max(55, smartQuality - 14) : smartQuality,
          width: maxW,
          height: maxH,
          stripMetadata,
          flattenBackground: chooseFlattenBg(fmt),
          effort: 4,
        });
        return { fmt, q: fmt === 'avif' ? Math.max(55, smartQuality - 14) : smartQuality, ...res };
      }),
    );

    trials.sort((a, b) => a.buffer.length - b.buffer.length);
    const winner = trials[0];
    const bytesSaved = originalSize - winner.buffer.length;

    return {
      buffer: winner.buffer,
      format: winner.fmt,
      mimeType: getMimeForFormat(winner.fmt),
      extension: getExtensionForFormat(winner.fmt),
      originalSize,
      outputSize: winner.buffer.length,
      bytesSaved,
      percentSaved: Number(((bytesSaved / originalSize) * 100).toFixed(2)),
      originalWidth: origW,
      originalHeight: origH,
      outputWidth: winner.width,
      outputHeight: winner.height,
      qualityUsed: winner.q,
      targetReached: null,
      warning:
        winner.buffer.length > originalSize
          ? 'Smart mode preserved high fidelity, resulting in minimal size change on an already optimized asset.'
          : null,
      mode: opts.mode,
    };
  }

  // MODE A: TARGET FILE SIZE (iterative quality + optional scale binary search)
  const targetBytes = opts.targetBytes ?? 50 * 1024;
  if (targetBytes < 1024) {
    throw new AppError('Target file size must be at least 1 KB (1024 bytes).', 400, 'INVALID_TARGET_SIZE');
  }

  const allowResize = opts.allowResize ?? true;
  const candidateFormats: EncodeFormat[] =
    requestedFmt !== 'auto'
      ? [requestedFmt]
      : hasAlpha && preserveTransparency
        ? ['webp', 'avif']
        : ['webp', 'avif', 'jpeg'];

  interface Trial {
    fmt: EncodeFormat;
    q: number;
    scale: number;
    buffer: Buffer;
    width: number;
    height: number;
  }

  const searchState: {
    bestUnderTarget: Trial | null;
    smallestOverall: Trial | null;
  } = {
    bestUnderTarget: null,
    smallestOverall: null,
  };

  const recordTrial = (trial: Trial) => {
    if (!searchState.smallestOverall || trial.buffer.length < searchState.smallestOverall.buffer.length) {
      searchState.smallestOverall = trial;
    }
    if (trial.buffer.length <= targetBytes) {
      // Prefer highest scale first, then highest quality, then closest to target
      if (
        !searchState.bestUnderTarget ||
        trial.scale > searchState.bestUnderTarget.scale ||
        (trial.scale === searchState.bestUnderTarget.scale &&
          trial.q > searchState.bestUnderTarget.q) ||
        (trial.scale === searchState.bestUnderTarget.scale &&
          trial.q === searchState.bestUnderTarget.q &&
          trial.buffer.length > searchState.bestUnderTarget.buffer.length)
      ) {
        searchState.bestUnderTarget = trial;
      }
    }
  };

  const scales = allowResize
    ? [1.0, 0.85, 0.7, 0.55, 0.42, 0.32, 0.24, 0.17, 0.12]
    : [1.0];

  for (const scale of scales) {
    const targetW = Math.max(48, Math.round(origW * scale));
    const targetH = Math.max(48, Math.round(origH * scale));

    let foundAtThisScale = false;

    for (const fmt of candidateFormats) {
      const minQ = fmt === 'png' ? 10 : 14;
      const maxQ = 92;

      // Quick lower-bound check at minQ to skip unnecessary binary searches when impossible at this scale
      const floorProbe = await encodeCandidate(inputBuffer, {
        format: fmt,
        quality: minQ,
        width: targetW,
        height: targetH,
        stripMetadata,
        flattenBackground: chooseFlattenBg(fmt),
        effort: 3,
      });
      recordTrial({ fmt, q: minQ, scale, ...floorProbe });

      if (floorProbe.buffer.length > targetBytes) {
        continue;
      }

      foundAtThisScale = true;
      let lo = minQ + 1;
      let hi = maxQ;

      for (let iter = 0; iter < 6 && lo <= hi; iter += 1) {
        const mid = Math.floor((lo + hi) / 2);
        const probe = await encodeCandidate(inputBuffer, {
          format: fmt,
          quality: mid,
          width: targetW,
          height: targetH,
          stripMetadata,
          flattenBackground: chooseFlattenBg(fmt),
          effort: 4,
        });
        recordTrial({ fmt, q: mid, scale, ...probe });

        if (probe.buffer.length <= targetBytes) {
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
    }

    if (foundAtThisScale && searchState.bestUnderTarget) {
      break;
    }
  }

  const finalPick = searchState.bestUnderTarget ?? searchState.smallestOverall;
  if (!finalPick) {
    throw new AppError('Failed to generate compressed output candidate.', 500, 'COMPRESSION_FAILED');
  }

  const targetReached = finalPick.buffer.length <= targetBytes;
  const bytesSaved = originalSize - finalPick.buffer.length;

  let warning: string | null = null;
  if (!targetReached) {
    warning = allowResize
      ? `Target of ${formatKb(targetBytes)} could not be reached without extreme visual destruction. Smallest achievable result is ${formatKb(finalPick.buffer.length)}.`
      : `Target of ${formatKb(targetBytes)} could not be reached while preserving original ${origW}×${origH} dimensions (smallest achieved: ${formatKb(finalPick.buffer.length)}). Enable "Allow automatic resizing" to shrink dimensions further.`;
  } else if (finalPick.scale < 0.35 || finalPick.q < 24) {
    warning = `Target size (${formatKb(targetBytes)}) reached using ${finalPick.fmt.toUpperCase()} at ${finalPick.q}% quality and ${finalPick.width}×${finalPick.height}px. Inspect visual clarity carefully.`;
  }

  return {
    buffer: finalPick.buffer,
    format: finalPick.fmt,
    mimeType: getMimeForFormat(finalPick.fmt),
    extension: getExtensionForFormat(finalPick.fmt),
    originalSize,
    outputSize: finalPick.buffer.length,
    bytesSaved,
    percentSaved: Number(((bytesSaved / originalSize) * 100).toFixed(2)),
    originalWidth: origW,
    originalHeight: origH,
    outputWidth: finalPick.width,
    outputHeight: finalPick.height,
    qualityUsed: finalPick.q,
    targetReached,
    warning,
    mode: opts.mode,
  };
}
