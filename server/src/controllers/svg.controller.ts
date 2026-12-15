import type { Request, Response } from 'express';
import { z } from 'zod';
import { optimizeSvg } from '../services/svg/svg.service.js';
import { formBoolean, formNumber } from '../middleware/validate.js';
import { buildContentDisposition, sanitizeOutputFilename } from '../utils/filename.js';
import { AppError } from '../utils/timeout.js';

const svgSchema = z.object({
  svg: z.string().max(5_000_000).optional(),
  filename: z.string().max(260).optional(),
  removeComments: formBoolean,
  removeMetadata: formBoolean,
  cleanupIds: formBoolean,
  collapseGroups: formBoolean,
  precision: formNumber(1, 6),
  prettify: formBoolean,
});

export async function svgOptimizeController(req: Request, res: Response): Promise<void> {
  const parsed = svgSchema.parse(req.body ?? {});
  let rawSvg = parsed.svg;
  let sourceName = parsed.filename ?? 'graphic.svg';

  if (req.file) {
    rawSvg = req.file.buffer.toString('utf8');
    sourceName = req.file.originalname;
  }

  if (!rawSvg || !rawSvg.trim()) {
    throw new AppError('Provide an SVG file upload or "svg" markup string.', 400, 'MISSING_SVG');
  }

  const result = optimizeSvg(rawSvg, {
    removeComments: parsed.removeComments,
    removeMetadata: parsed.removeMetadata,
    cleanupIds: parsed.cleanupIds,
    collapseGroups: parsed.collapseGroups,
    precision: parsed.precision,
    prettify: parsed.prettify,
  });

  const filename = sanitizeOutputFilename(sourceName, 'svg', 'min');

  if (req.query.output === 'raw') {
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Content-Disposition', buildContentDisposition(filename));
    res.send(result.optimizedSvg);
    return;
  }

  res.json({
    filename,
    ...result,
  });
}
