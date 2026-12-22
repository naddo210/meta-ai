import type { Request, Response } from 'express';
import { z } from 'zod';
import { processBulkImages } from '../services/bulk/bulk.service.js';
import { parseJsonField } from '../middleware/validate.js';
import { buildContentDisposition } from '../utils/filename.js';
import { processingPool } from '../workers/concurrencyPool.js';
import { AppError } from '../utils/timeout.js';
import { env } from '../config/env.js';

const bulkOptionsSchema = z.object({
  operation: z.enum(['compress', 'convert', 'resize', 'clean_metadata', 'edit_metadata']),
  compress: z
    .object({
      mode: z.enum(['target_size', 'quality', 'smart', 'lossless']).default('smart'),
      targetBytes: z.number().min(1024).max(50 * 1024 * 1024).optional(),
      quality: z.number().min(1).max(100).optional(),
      preset: z.enum(['low', 'balanced', 'high', 'custom']).optional(),
      outputFormat: z.enum(['auto', 'jpeg', 'png', 'webp', 'avif']).optional(),
      allowResize: z.boolean().optional(),
      preserveTransparency: z.boolean().optional(),
      backgroundColor: z.string().max(20).optional(),
      stripMetadata: z.boolean().optional(),
    })
    .optional(),
  convert: z
    .object({
      targetFormat: z.enum(['jpeg', 'png', 'webp', 'avif', 'tiff']),
      quality: z.number().min(1).max(100).optional(),
      backgroundColor: z.string().max(20).optional(),
      stripMetadata: z.boolean().optional(),
    })
    .optional(),
  resize: z
    .object({
      width: z.number().int().min(1).max(12000).optional(),
      height: z.number().int().min(1).max(12000).optional(),
      percentage: z.number().min(1).max(500).optional(),
      fit: z.enum(['contain', 'cover', 'fill', 'inside', 'outside']).optional(),
      outputFormat: z.enum(['original', 'jpeg', 'png', 'webp', 'avif']).optional(),
      quality: z.number().min(1).max(100).optional(),
    })
    .optional(),
  clean: z
    .object({
      removeAll: z.boolean().optional(),
      removeExif: z.boolean().optional(),
      removeIptc: z.boolean().optional(),
      removeXmp: z.boolean().optional(),
      removeGps: z.boolean().optional(),
      removeCamera: z.boolean().optional(),
      removePersonal: z.boolean().optional(),
      preserveColorProfile: z.boolean().optional(),
      preserveOrientation: z.boolean().optional(),
    })
    .optional(),
  editMetadata: z
    .object({
      content: z
        .object({
          description: z.string().max(4000).nullable().optional(),
          title: z.string().max(500).nullable().optional(),
          keywords: z.array(z.string().max(120)).max(60).nullable().optional(),
          documentName: z.string().max(300).nullable().optional(),
          userComment: z.string().max(4000).nullable().optional(),
        })
        .optional(),
      authorCopyright: z
        .object({
          artist: z.string().max(300).nullable().optional(),
          copyright: z.string().max(500).nullable().optional(),
          creator: z.string().max(300).nullable().optional(),
          usageTerms: z.string().max(1000).nullable().optional(),
        })
        .optional(),
      xmpPanel: z
        .object({
          creatorTool: z.string().max(300).nullable().optional(),
          rating: z.number().int().min(0).max(5).nullable().optional(),
          label: z.string().max(120).nullable().optional(),
        })
        .optional(),
      exif: z
        .object({
          cameraMake: z.string().max(200).optional(),
          cameraModel: z.string().max(200).optional(),
          lensModel: z.string().max(200).optional(),
          dateTaken: z.string().max(64).optional(),
          orientation: z.coerce.number().int().min(1).max(8).optional(),
          gpsLatitude: z.union([z.number(), z.string()]).optional(),
          gpsLongitude: z.union([z.number(), z.string()]).optional(),
        })
        .optional(),
    })
    .optional(),
  filenamePrefix: z.string().max(50).optional(),
  filenameSuffix: z.string().max(50).optional(),
});

export async function bulkProcessController(req: Request, res: Response): Promise<void> {
  const files = req.files as Express.Multer.File[] | undefined;
  if (!files || files.length === 0) {
    throw new AppError('No files uploaded. Provide multipart field "files".', 400, 'MISSING_FILES');
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = parseJsonField(req.body?.options ?? req.body, {});
  } catch {
    throw new AppError('Invalid bulk options JSON.', 400, 'INVALID_BULK_OPTIONS');
  }
  const parsed = bulkOptionsSchema.parse(parsedRaw);

  const timeoutMs = Math.min(180_000, env.processingTimeoutMs * Math.max(1, Math.ceil(files.length / 3)));

  const result = await processingPool.run(
    () =>
      processBulkImages(
        files.map((f) => ({ buffer: f.buffer, originalname: f.originalname, mimetype: f.mimetype })),
        parsed.operation,
        {
          compress: parsed.compress,
          convert: parsed.convert,
          resize: parsed.resize,
          clean: parsed.clean,
          editMetadata: parsed.editMetadata,
          filenamePrefix: parsed.filenamePrefix,
          filenameSuffix: parsed.filenameSuffix,
        },
      ),
    'Bulk image processing',
    timeoutMs,
  );

  const metaPayload = {
    completedCount: result.completedCount,
    failedCount: result.failedCount,
    totalOriginalSize: result.totalOriginalSize,
    totalOutputSize: result.totalOutputSize,
    items: result.items,
  };

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', buildContentDisposition('pixelforge-batch.zip'));
  res.setHeader('X-PixelForge-Result', Buffer.from(JSON.stringify(metaPayload)).toString('base64'));
  res.send(result.zipBuffer);
}
