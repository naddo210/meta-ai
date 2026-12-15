import type { Request, Response } from 'express';
import { z } from 'zod';
import { compressImage } from '../services/compression/compression.service.js';
import { requireUploadedFile } from '../middleware/upload.js';
import { formBoolean, formNumber } from '../middleware/validate.js';
import { buildContentDisposition, sanitizeOutputFilename } from '../utils/filename.js';
import { processingPool } from '../workers/concurrencyPool.js';

const compressSchema = z.object({
  mode: z.enum(['target_size', 'quality', 'smart', 'lossless']).default('smart'),
  targetBytes: formNumber(1024, 50 * 1024 * 1024),
  quality: formNumber(1, 100),
  preset: z.enum(['low', 'balanced', 'high', 'custom']).optional(),
  outputFormat: z.enum(['auto', 'jpeg', 'png', 'webp', 'avif']).default('auto'),
  allowResize: formBoolean,
  preserveTransparency: formBoolean,
  backgroundColor: z.string().max(20).optional(),
  stripMetadata: formBoolean,
});

export async function compressController(req: Request, res: Response): Promise<void> {
  const file = requireUploadedFile(req.file);
  const parsed = compressSchema.parse(req.body);

  const result = await processingPool.run(
    () =>
      compressImage(file.buffer, file.originalname, file.mimetype, {
        mode: parsed.mode,
        targetBytes: parsed.targetBytes,
        quality: parsed.quality,
        preset: parsed.preset,
        outputFormat: parsed.outputFormat,
        allowResize: parsed.allowResize,
        preserveTransparency: parsed.preserveTransparency,
        backgroundColor: parsed.backgroundColor,
        stripMetadata: parsed.stripMetadata,
      }),
    'Image compression',
  );

  const filename = sanitizeOutputFilename(file.originalname, result.extension, 'compressed');
  const metaPayload = {
    filename,
    format: result.format,
    mimeType: result.mimeType,
    originalSize: result.originalSize,
    outputSize: result.outputSize,
    bytesSaved: result.bytesSaved,
    percentSaved: result.percentSaved,
    originalWidth: result.originalWidth,
    originalHeight: result.originalHeight,
    outputWidth: result.outputWidth,
    outputHeight: result.outputHeight,
    qualityUsed: result.qualityUsed,
    targetReached: result.targetReached,
    warning: result.warning,
    mode: result.mode,
  };

  res.setHeader('Content-Type', result.mimeType);
  res.setHeader('Content-Disposition', buildContentDisposition(filename));
  res.setHeader('X-PixelForge-Result', Buffer.from(JSON.stringify(metaPayload)).toString('base64'));
  res.send(result.buffer);
}
