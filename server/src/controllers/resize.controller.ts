import type { Request, Response } from 'express';
import { z } from 'zod';
import { resizeImage } from '../services/resizing/resizing.service.js';
import { requireUploadedFile } from '../middleware/upload.js';
import { formBoolean, formNumber } from '../middleware/validate.js';
import { buildContentDisposition, sanitizeOutputFilename } from '../utils/filename.js';
import { processingPool } from '../workers/concurrencyPool.js';

const resizeSchema = z.object({
  width: formNumber(1, 12000),
  height: formNumber(1, 12000),
  percentage: formNumber(1, 500),
  fit: z.enum(['contain', 'cover', 'fill', 'inside', 'outside']).default('inside'),
  position: z.enum(['center', 'top', 'bottom', 'left', 'right', 'entropy', 'attention']).default('center'),
  backgroundColor: z.string().max(20).optional(),
  withoutEnlargement: formBoolean,
  outputFormat: z.enum(['original', 'jpeg', 'png', 'webp', 'avif']).default('original'),
  quality: formNumber(1, 100),
});

export async function resizeController(req: Request, res: Response): Promise<void> {
  const file = requireUploadedFile(req.file);
  const parsed = resizeSchema.parse(req.body);

  const result = await processingPool.run(
    () =>
      resizeImage(file.buffer, file.originalname, file.mimetype, {
        width: parsed.width,
        height: parsed.height,
        percentage: parsed.percentage,
        fit: parsed.fit,
        position: parsed.position,
        backgroundColor: parsed.backgroundColor,
        withoutEnlargement: parsed.withoutEnlargement,
        outputFormat: parsed.outputFormat,
        quality: parsed.quality,
      }),
    'Image resizing',
  );

  const filename = sanitizeOutputFilename(
    file.originalname,
    result.extension,
    `${result.outputWidth}x${result.outputHeight}`,
  );
  const metaPayload = {
    filename,
    format: result.format,
    mimeType: result.mimeType,
    originalSize: result.originalSize,
    outputSize: result.outputSize,
    originalWidth: result.originalWidth,
    originalHeight: result.originalHeight,
    outputWidth: result.outputWidth,
    outputHeight: result.outputHeight,
  };

  res.setHeader('Content-Type', result.mimeType);
  res.setHeader('Content-Disposition', buildContentDisposition(filename));
  res.setHeader('X-PixelForge-Result', Buffer.from(JSON.stringify(metaPayload)).toString('base64'));
  res.send(result.buffer);
}
