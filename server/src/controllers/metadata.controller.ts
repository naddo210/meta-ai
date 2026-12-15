import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  cleanMetadata,
  editMetadata,
  readMetadata,
} from '../services/metadata/metadata.service.js';
import { requireUploadedFile } from '../middleware/upload.js';
import { formBoolean, parseJsonField } from '../middleware/validate.js';
import { buildContentDisposition, sanitizeOutputFilename } from '../utils/filename.js';
import { processingPool } from '../workers/concurrencyPool.js';
import { AppError } from '../utils/timeout.js';

const metadataEditPayloadSchema = z.object({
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
  iptc: z
    .object({
      creator: z.string().max(300).optional(),
      copyright: z.string().max(500).optional(),
      credit: z.string().max(300).optional(),
      source: z.string().max(300).optional(),
      caption: z.string().max(2000).optional(),
      keywords: z.array(z.string().max(100)).max(50).optional(),
      instructions: z.string().max(1000).optional(),
    })
    .optional(),
  xmp: z
    .object({
      author: z.string().max(300).optional(),
      title: z.string().max(500).optional(),
      description: z.string().max(2000).optional(),
      rights: z.string().max(500).optional(),
      subject: z.array(z.string().max(100)).max(50).optional(),
    })
    .optional(),
});

const cleanSchema = z.object({
  removeAll: formBoolean,
  removeExif: formBoolean,
  removeIptc: formBoolean,
  removeXmp: formBoolean,
  removeGps: formBoolean,
  removeCamera: formBoolean,
  removePersonal: formBoolean,
  preserveColorProfile: formBoolean,
  preserveOrientation: formBoolean,
});

export async function metadataReadController(req: Request, res: Response): Promise<void> {
  const file = requireUploadedFile(req.file);
  const metadata = await processingPool.run(
    () => readMetadata(file.buffer, file.originalname, file.mimetype),
    'Metadata inspection',
  );
  res.json(metadata);
}

export async function metadataEditController(req: Request, res: Response): Promise<void> {
  const file = requireUploadedFile(req.file);
  let rawEdits: unknown;
  try {
    rawEdits = parseJsonField(req.body?.metadata ?? req.body?.edits ?? req.body, {});
  } catch {
    throw new AppError('Invalid metadata JSON payload.', 400, 'INVALID_METADATA_JSON');
  }

  const parsedEdits = metadataEditPayloadSchema.parse(rawEdits);
  const result = await processingPool.run(
    () => editMetadata(file.buffer, file.originalname, file.mimetype, parsedEdits),
    'Metadata editing',
  );

  const filename = sanitizeOutputFilename(file.originalname, result.extension, 'metadata');
  if (req.query.output === 'binary') {
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', buildContentDisposition(filename));
    res.send(result.buffer);
    return;
  }

  res.json({
    filename,
    format: result.format,
    mimeType: result.mimeType,
    originalSize: result.originalSize,
    outputSize: result.outputSize,
    verified: result.verified,
    updatedFields: result.updatedFields,
    rejectedOrUnsupportedFields: result.rejectedOrUnsupportedFields,
    formatNotes: result.formatNotes,
    metadata: result.metadata,
    imageBase64: result.buffer.toString('base64'),
  });
}

export async function metadataCleanController(req: Request, res: Response): Promise<void> {
  const file = requireUploadedFile(req.file);
  const parsed = cleanSchema.parse(req.body);

  const result = await processingPool.run(
    () => cleanMetadata(file.buffer, file.originalname, file.mimetype, parsed),
    'Metadata cleaning',
  );

  const filename = sanitizeOutputFilename(file.originalname, result.extension, 'cleaned');
  if (req.query.output === 'binary') {
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', buildContentDisposition(filename));
    res.send(result.buffer);
    return;
  }

  res.json({
    filename,
    format: result.format,
    mimeType: result.mimeType,
    originalSize: result.originalSize,
    outputSize: result.outputSize,
    dimensionsPreserved: result.dimensionsPreserved,
    pixelsModified: result.pixelsModified,
    before: result.before,
    after: result.after,
    removedFields: result.removedFields,
    remainingFields: result.remainingFields,
    imageBase64: result.buffer.toString('base64'),
  });
}
