import JSZip from 'jszip';
import { compressImage, type CompressOptions } from '../compression/compression.service.js';
import { convertImageFormat, type ConversionTargetFormat } from '../conversion/conversion.service.js';
import { resizeImage, type ResizeOptions } from '../resizing/resizing.service.js';
import {
  cleanMetadata,
  editMetadata,
  type CleanMetadataOptions,
  type MetadataEditInput,
} from '../metadata/metadata.service.js';
import { sanitizeOutputFilename } from '../../utils/filename.js';
import { AppError } from '../../utils/timeout.js';

export type BulkOperation = 'compress' | 'convert' | 'resize' | 'clean_metadata' | 'edit_metadata';

export interface BulkFileInput {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

export interface BulkItemReport {
  originalFilename: string;
  outputFilename: string | null;
  status: 'completed' | 'failed';
  originalSize: number;
  outputSize: number | null;
  percentSaved: number | null;
  outputFormat: string | null;
  verified?: boolean;
  updatedFieldsCount?: number;
  rejectedFields?: Array<{ field: string; reason: string }>;
  error: string | null;
}

export interface BulkProcessResult {
  zipBuffer: Buffer;
  items: BulkItemReport[];
  completedCount: number;
  failedCount: number;
  totalOriginalSize: number;
  totalOutputSize: number;
}

export async function processBulkImages(
  files: BulkFileInput[],
  operation: BulkOperation,
  options: {
    compress?: CompressOptions;
    convert?: { targetFormat: ConversionTargetFormat; quality?: number; backgroundColor?: string; stripMetadata?: boolean };
    resize?: ResizeOptions;
    clean?: CleanMetadataOptions;
    editMetadata?: MetadataEditInput;
    filenamePrefix?: string;
    filenameSuffix?: string;
  },
): Promise<BulkProcessResult> {
  if (!files.length) {
    throw new AppError('Provide at least one image for bulk processing.', 400, 'EMPTY_BATCH');
  }

  const zip = new JSZip();
  const items: BulkItemReport[] = [];
  const usedNames = new Set<string>();
  let totalOriginalSize = 0;
  let totalOutputSize = 0;
  let completedCount = 0;
  let failedCount = 0;

  const ensureUniqueName = (candidate: string): string => {
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
    const dot = candidate.lastIndexOf('.');
    const base = dot > 0 ? candidate.slice(0, dot) : candidate;
    const ext = dot > 0 ? candidate.slice(dot) : '';
    let counter = 2;
    while (usedNames.has(`${base}-${counter}${ext}`)) {
      counter += 1;
    }
    const unique = `${base}-${counter}${ext}`;
    usedNames.add(unique);
    return unique;
  };

  const CONCURRENCY = 2;
  for (let i = 0; i < files.length; i += CONCURRENCY) {
    const chunk = files.slice(i, i + CONCURRENCY);
    const chunkResults = await Promise.all(
      chunk.map(async (file) => {
        totalOriginalSize += file.buffer.length;
        try {
          let outBuf: Buffer;
          let outExt: string;
          let outFmt: string;
          let verified: boolean | undefined;
          let updatedFieldsCount: number | undefined;
          let rejectedFields: Array<{ field: string; reason: string }> | undefined;

          if (operation === 'compress') {
            const res = await compressImage(
              file.buffer,
              file.originalname,
              file.mimetype,
              options.compress ?? { mode: 'smart' },
            );
            outBuf = res.buffer;
            outExt = res.extension;
            outFmt = res.format;
          } else if (operation === 'convert') {
            const res = await convertImageFormat(
              file.buffer,
              file.originalname,
              file.mimetype,
              options.convert ?? { targetFormat: 'webp', quality: 85 },
            );
            outBuf = res.buffer;
            outExt = res.extension;
            outFmt = res.targetFormat;
          } else if (operation === 'resize') {
            const res = await resizeImage(
              file.buffer,
              file.originalname,
              file.mimetype,
              options.resize ?? { width: 1200 },
            );
            outBuf = res.buffer;
            outExt = res.extension;
            outFmt = res.format;
          } else if (operation === 'edit_metadata') {
            if (!options.editMetadata) {
              throw new AppError('Provide metadata fields to apply in bulk.', 400, 'NO_METADATA_EDITS');
            }
            const res = await editMetadata(
              file.buffer,
              file.originalname,
              file.mimetype,
              options.editMetadata,
            );
            outBuf = res.buffer;
            outExt = res.extension;
            outFmt = res.format;
            verified = res.verified;
            updatedFieldsCount = res.updatedFields.length;
            rejectedFields = res.rejectedOrUnsupportedFields;
          } else {
            const res = await cleanMetadata(
              file.buffer,
              file.originalname,
              file.mimetype,
              options.clean ?? { removeAll: true },
            );
            outBuf = res.buffer;
            outExt = res.extension;
            outFmt = res.format;
          }

          const rawBase = options.filenamePrefix
            ? `${options.filenamePrefix}-${file.originalname}`
            : file.originalname;
          const outName = ensureUniqueName(
            sanitizeOutputFilename(rawBase, outExt, options.filenameSuffix ?? ''),
          );
          const bytesSaved = file.buffer.length - outBuf.length;

          return {
            ok: true as const,
            outName,
            outBuf,
            outFmt,
            report: {
              originalFilename: file.originalname,
              outputFilename: outName,
              status: 'completed' as const,
              originalSize: file.buffer.length,
              outputSize: outBuf.length,
              percentSaved: Number(((bytesSaved / file.buffer.length) * 100).toFixed(2)),
              outputFormat: outFmt,
              ...(verified !== undefined ? { verified, updatedFieldsCount, rejectedFields } : {}),
              error: null,
            },
          };
        } catch (err) {
          return {
            ok: false as const,
            report: {
              originalFilename: file.originalname,
              outputFilename: null,
              status: 'failed' as const,
              originalSize: file.buffer.length,
              outputSize: null,
              percentSaved: null,
              outputFormat: null,
              error: err instanceof Error ? err.message : 'Processing failed.',
            },
          };
        }
      }),
    );

    for (const res of chunkResults) {
      items.push(res.report);
      if (res.ok) {
        zip.file(res.outName, res.outBuf);
        completedCount += 1;
        totalOutputSize += res.outBuf.length;
      } else {
        failedCount += 1;
      }
    }
  }

  zip.file(
    'pixelforge-report.json',
    JSON.stringify(
      {
        operation,
        completedCount,
        failedCount,
        totalOriginalSize,
        totalOutputSize,
        items,
      },
      null,
      2,
    ),
  );

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    zipBuffer,
    items,
    completedCount,
    failedCount,
    totalOriginalSize,
    totalOutputSize,
  };
}
