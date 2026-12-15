import type { Request, Response } from 'express';
import { z } from 'zod';
import { convertImageFormat } from '../services/conversion/conversion.service.js';
import { requireUploadedFile } from '../middleware/upload.js';
import { formBoolean, formNumber } from '../middleware/validate.js';
import { buildContentDisposition, sanitizeOutputFilename } from '../utils/filename.js';
import { processingPool } from '../workers/concurrencyPool.js';

const convertSchema = z.object({
  targetFormat: z.enum(['jpeg', 'png', 'webp', 'avif', 'tiff']),
  quality: formNumber(1, 100),
  backgroundColor: z.string().max(20).optional(),
  flattenTransparency: formBoolean,
  stripMetadata: formBoolean,
});

export async function convertController(req: Request, res: Response): Promise<void> {
  const file = requireUploadedFile(req.file);
  const parsed = convertSchema.parse(req.body);

  const result = await processingPool.run(
    () =>
      convertImageFormat(file.buffer, file.originalname, file.mimetype, {
        targetFormat: parsed.targetFormat,
        quality: parsed.quality,
        backgroundColor: parsed.backgroundColor,
        flattenTransparency: parsed.flattenTransparency,
        stripMetadata: parsed.stripMetadata,
      }),
    'Image conversion',
  );

  const filename = sanitizeOutputFilename(file.originalname, result.extension);
  const metaPayload = {
    filename,
    sourceFormat: result.sourceFormat,
    targetFormat: result.targetFormat,
    verifiedFormat: result.verifiedFormat,
    mimeType: result.mimeType,
    originalSize: result.originalSize,
    outputSize: result.outputSize,
    width: result.width,
    height: result.height,
    hadAlpha: result.hadAlpha,
    flattenedTransparency: result.flattenedTransparency,
  };

  res.setHeader('Content-Type', result.mimeType);
  res.setHeader('Content-Disposition', buildContentDisposition(filename));
  res.setHeader('X-PixelForge-Result', Buffer.from(JSON.stringify(metaPayload)).toString('base64'));
  res.send(result.buffer);
}
