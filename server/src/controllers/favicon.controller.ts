import type { Request, Response } from 'express';
import { z } from 'zod';
import { generateFaviconPackage } from '../services/favicon/favicon.service.js';
import { requireUploadedFile } from '../middleware/upload.js';
import { buildContentDisposition } from '../utils/filename.js';
import { processingPool } from '../workers/concurrencyPool.js';

const faviconSchema = z.object({
  appName: z.string().max(80).optional(),
  themeColor: z
    .string()
    .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
    .optional(),
});

export async function faviconGenerateController(req: Request, res: Response): Promise<void> {
  const file = requireUploadedFile(req.file);
  const parsed = faviconSchema.parse(req.body ?? {});

  const pkg = await processingPool.run(
    () =>
      generateFaviconPackage(
        file.buffer,
        file.originalname,
        file.mimetype,
        parsed.appName,
        parsed.themeColor,
      ),
    'Favicon package generation',
  );

  if (req.query.output === 'zip') {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', buildContentDisposition('pixelforge-favicons.zip'));
    res.send(pkg.zipBuffer);
    return;
  }

  res.json({
    zipBase64: pkg.zipBuffer.toString('base64'),
    assets: pkg.assets,
    htmlSnippet: pkg.htmlSnippet,
    webManifest: pkg.webManifest,
  });
}
