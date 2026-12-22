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
  if (preset === 'balanced') return 74;
  if (preset === 'high') return 86;
  return Math.min(100, Math.max(1, Math.round(quality ?? 74)));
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
  const effort = options.effort ?? 5;

  switch (options.format) {
    case 'jpeg':
      pipeline = pipeline.jpeg({
        quality: q,
        mozjpeg: true,
        progressive: true,
        trellisQuantisation: true,
        overshootDeringing: true,
        optimizeScans: effort >= 5,
        optimizeCoding: true,
        chromaSubsampling: q > 90 ? '4:4:4' : '4:2:0',
      });
      break;
    case 'webp':
      pipeline = pipeline.webp(
        options.lossless
          ? { lossless: true, effort: Math.min(6, effort) }
          : {
              quality: q,
              effort: Math.min(6, effort),
              smartSubsample: true,
              alphaQuality: Math.max(40, q),
            },
      );
      break;
    case 'avif':
      pipeline = pipeline.avif(
        options.lossless
          ? { lossless: true, effort: Math.min(6, effort) }
          : {
              quality: q,
              effort: Math.min(4, effort),
              chromaSubsampling: '4:2:0',
            },
      );
      break;
    case 'png':
      if (options.lossless) {
        pipeline = pipeline.png({
          compressionLevel: 9,
          adaptiveFiltering: true,
          palette: false,
          effort: 10,
        });
      } else {
        pipeline = pipeline.png({
          compressionLevel: 9,
          palette: true,
          quality: q,
          effort: 10,
          dither: 0.7,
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
      targetFmt =
        sourceFormat === 'png' || sourceFormat === 'webp' || sourceFormat === 'avif' || sourceFormat === 'tiff'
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
      effort: 6,
    });

    const bytesSaved = originalSize - result.buffer.length;
    const warning =
      result.buffer.length > originalSize
        ? `Output (${formatKb(result.buffer.length)}) is larger than original (${formatKb(originalSize)}) at ${q}% quality. Lower quality or switch output format to WebP / AVIF for stronger compression.`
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
    const isComplexPhoto = avgStdev > 38 || origW * origH > 900_000;

    const candidateFormats: EncodeFormat[] =
      requestedFmt !== 'auto'
        ? [requestedFmt]
        : hasAlpha && preserveTransparency
          ? avgStdev < 28
            ? ['webp', 'avif', 'png']
            : ['webp', 'avif']
          : ['webp', 'avif', 'jpeg'];

    const baseQ = isComplexPhoto ? 72 : 78;
    let maxW = origW;
    let maxH = origH;
    if (opts.allowResize && Math.max(origW, origH) > 2560) {
      const scale = 2560 / Math.max(origW, origH);
      maxW = Math.round(origW * scale);
      maxH = Math.round(origH * scale);
    }

    const runTrialsAt = async (qualityLevel: number) =>
      Promise.all(
        candidateFormats.map(async (fmt) => {
          const q = fmt === 'avif' ? Math.max(42, qualityLevel - 18) : qualityLevel;
          const res = await encodeCandidate(inputBuffer, {
            format: fmt,
            quality: q,
            width: maxW,
            height: maxH,
            stripMetadata,
            flattenBackground: chooseFlattenBg(fmt),
            effort: fmt === 'avif' ? 3 : 5,
          });
          return { fmt, q, ...res };
        }),
      );

    let trials = await runTrialsAt(baseQ);
    trials.sort((a, b) => a.buffer.length - b.buffer.length);

    // If source image was already heavily compressed and baseQ didn't save >= 12%, test a tighter perceptual step
    if (trials[0].buffer.length > originalSize * 0.88) {
      const tighter = await runTrialsAt(58);
      trials = [...trials, ...tighter].sort((a, b) => a.buffer.length - b.buffer.length);
    }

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
        winner.buffer.length >= originalSize
          ? 'Input image was already ultra-compressed; further reduction without resizing or heavy quality loss was minimal.'
          : null,
      mode: opts.mode,
    };
  }

  // MODE A: TARGET FILE SIZE (quality-first search + deeper downscale fallback)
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
    bestCleanUnderTarget: Trial | null;
    bestAnyUnderTarget: Trial | null;
    smallestOverall: Trial | null;
  } = {
    bestCleanUnderTarget: null,
    bestAnyUnderTarget: null,
    smallestOverall: null,
  };

  const CLEAN_MIN_Q = 36;

  const isBetterTrial = (candidate: Trial, current: Trial | null): boolean => {
    if (!current) return true;
    if (candidate.scale !== current.scale) return candidate.scale > current.scale;
    if (candidate.q !== current.q) return candidate.q > current.q;
    return candidate.buffer.length > current.buffer.length;
  };

  const recordTrial = (trial: Trial) => {
    if (!searchState.smallestOverall || trial.buffer.length < searchState.smallestOverall.buffer.length) {
      searchState.smallestOverall = trial;
    }
    if (trial.buffer.length <= targetBytes) {
      if (isBetterTrial(trial, searchState.bestAnyUnderTarget)) {
        searchState.bestAnyUnderTarget = trial;
      }
      if (trial.q >= CLEAN_MIN_Q && isBetterTrial(trial, searchState.bestCleanUnderTarget)) {
        searchState.bestCleanUnderTarget = trial;
      }
    }
  };

  const scales = allowResize
    ? [1.0, 0.8, 0.64, 0.5, 0.38, 0.28, 0.2, 0.14, 0.09]
    : [1.0];

  for (const scale of scales) {
    const targetW = Math.max(48, Math.round(origW * scale));
    const targetH = Math.max(48, Math.round(origH * scale));

    // Avoid redundant duplicate resolution iterations at ultra-tiny scales
    if (scale < 1.0 && targetW === 48 && targetH === 48 && searchState.smallestOverall?.width === 48) {
      break;
    }

    for (const fmt of candidateFormats) {
      const minQ = fmt === 'png' ? 10 : 12;
      const maxQ = 92;
      const probeEffort = fmt === 'avif' ? 2 : 3;

      const floorProbe = await encodeCandidate(inputBuffer, {
        format: fmt,
        quality: minQ,
        width: targetW,
        height: targetH,
        stripMetadata,
        flattenBackground: chooseFlattenBg(fmt),
        effort: probeEffort,
      });
      recordTrial({ fmt, q: minQ, scale, ...floorProbe });

      if (floorProbe.buffer.length > targetBytes) {
        continue;
      }

      let lo = minQ + 1;
      let hi = maxQ;

      for (let iter = 0; iter < 5 && lo <= hi; iter += 1) {
        const mid = Math.floor((lo + hi) / 2);
        const probe = await encodeCandidate(inputBuffer, {
          format: fmt,
          quality: mid,
          width: targetW,
          height: targetH,
          stripMetadata,
          flattenBackground: chooseFlattenBg(fmt),
          effort: probeEffort,
        });
        recordTrial({ fmt, q: mid, scale, ...probe });

        if (probe.buffer.length <= targetBytes) {
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
    }

    // Stop early as soon as we found a crisp candidate (q >= CLEAN_MIN_Q) at the highest feasible scale!
    if (searchState.bestCleanUnderTarget) {
      break;
    }
    // If resizing isn't allowed, only one scale (1.0) exists
    if (!allowResize) {
      break;
    }
  }

  let finalPick =
    searchState.bestCleanUnderTarget ??
    searchState.bestAnyUnderTarget ??
    searchState.smallestOverall;

  if (!finalPick) {
    throw new AppError('Failed to generate compressed output candidate.', 500, 'COMPRESSION_FAILED');
  }

  // Final high-effort pass on winner (keeping if still <= targetBytes or smaller than probe)
  const polished = await encodeCandidate(inputBuffer, {
    format: finalPick.fmt,
    quality: finalPick.q,
    width: finalPick.width,
    height: finalPick.height,
    stripMetadata,
    flattenBackground: chooseFlattenBg(finalPick.fmt),
    effort: finalPick.fmt === 'avif' ? 4 : 6,
  });
  if (polished.buffer.length <= targetBytes || polished.buffer.length <= finalPick.buffer.length) {
    finalPick = { ...finalPick, ...polished };
  }

  const targetReached = finalPick.buffer.length <= targetBytes;
  const bytesSaved = originalSize - finalPick.buffer.length;

  let warning: string | null = null;
  if (!targetReached) {
    warning = allowResize
      ? `Target of ${formatKb(targetBytes)} could not be reached without extreme visual destruction. Smallest achievable result is ${formatKb(finalPick.buffer.length)}.`
      : `Target of ${formatKb(targetBytes)} could not be reached while preserving original ${origW}×${origH} dimensions (smallest achieved: ${formatKb(finalPick.buffer.length)}). Enable "Allow automatic resizing" to shrink dimensions further.`;
  } else if (finalPick.scale < 0.32 || finalPick.q < 24) {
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
