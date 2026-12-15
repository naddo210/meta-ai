import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  generateOptionalAiAltText,
  generateSeoSuggestion,
} from '../services/seo/seo.service.js';

const seoRenameItemSchema = z.object({
  originalFilename: z.string().min(1).max(260),
  title: z.string().max(180).optional(),
  subject: z.string().max(180).optional(),
  location: z.string().max(120).optional(),
  targetFormat: z.enum(['jpg', 'jpeg', 'png', 'webp', 'avif', 'svg', 'gif']).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  fileSize: z.number().int().nonnegative().optional(),
});

const seoRenameSchema = z.object({
  items: z.array(seoRenameItemSchema).min(1).max(100),
  aiAltRequest: z
    .object({
      imageBase64: z.string().max(4_000_000),
      mimeType: z.string().max(50),
      contextHint: z.string().max(200).optional(),
    })
    .optional(),
});

export async function seoRenameController(req: Request, res: Response): Promise<void> {
  const parsed = seoRenameSchema.parse(req.body);
  const suggestions = parsed.items.map(generateSeoSuggestion);

  const aiAlt = parsed.aiAltRequest
    ? await generateOptionalAiAltText(
        parsed.aiAltRequest.imageBase64,
        parsed.aiAltRequest.mimeType,
        parsed.aiAltRequest.contextHint,
      )
    : undefined;

  res.json({
    suggestions,
    aiAlt,
  });
}
