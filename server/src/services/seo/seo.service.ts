import path from 'node:path';
import { env } from '../../config/env.js';

export interface SeoFileInput {
  originalFilename: string;
  title?: string;
  subject?: string;
  location?: string;
  targetFormat?: string;
  width?: number;
  height?: number;
  fileSize?: number;
}

export interface SeoRenameResult {
  originalFilename: string;
  suggestedFilename: string;
  slug: string;
  extensionValid: boolean;
  warnings: string[];
  recommendations: string[];
}

function slugifySegment(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

const GENERIC_CAMERA_RE = /^(img|dsc|dscn|dscf|pxl|screenshot|photo|image|pic|whatsapp|untitled|capture)[-_0-9]*$/i;

export function generateSeoSuggestion(item: SeoFileInput): SeoRenameResult {
  const parsed = path.parse(path.basename(item.originalFilename));
  const rawExt = parsed.ext.replace('.', '').toLowerCase();
  const allowedExts = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'svg', 'gif', 'tiff']);
  const extensionValid = allowedExts.has(rawExt);

  const outExt = item.targetFormat
    ? item.targetFormat === 'jpeg'
      ? 'jpg'
      : item.targetFormat.toLowerCase()
    : rawExt === 'jpeg'
      ? 'jpg'
      : rawExt || 'webp';

  const parts = [item.title, item.subject, item.location]
    .map((v) => (v ? slugifySegment(v) : ''))
    .filter(Boolean);

  let slug = parts.join('-').replace(/-{2,}/g, '-');

  if (!slug) {
    const baseSlug = slugifySegment(parsed.name);
    if (!baseSlug || GENERIC_CAMERA_RE.test(parsed.name)) {
      slug = 'descriptive-web-image';
    } else {
      slug = baseSlug;
    }
  }

  // Keep SEO slugs concise and readable (<= 80 chars)
  if (slug.length > 80) {
    slug = slug.slice(0, 80).replace(/-+$/, '');
  }

  const warnings: string[] = [];
  const recommendations: string[] = [];

  if (GENERIC_CAMERA_RE.test(parsed.name)) {
    warnings.push('Original filename appears to be a generic camera or screenshot identifier.');
  }
  if (!extensionValid) {
    warnings.push(`Unusual or unsupported extension ".${rawExt || 'none'}" detected.`);
  }
  if (item.fileSize && item.fileSize > 250 * 1024) {
    warnings.push(
      `File size (${(item.fileSize / 1024).toFixed(0)} KB) is heavy for web LCP; target < 150 KB where possible.`,
    );
  }
  if (item.width && item.width > 2400) {
    recommendations.push(
      `Image width (${item.width}px) exceeds standard viewport width; consider resizing or generating responsive srcset.`,
    );
  }
  if (rawExt === 'png' || rawExt === 'jpg' || rawExt === 'jpeg') {
    recommendations.push('Consider delivering WebP or AVIF for smaller payloads and faster Core Web Vitals.');
  }
  if (!parts.length) {
    recommendations.push('Add a descriptive subject or title to generate a human-readable keyword slug.');
  }

  return {
    originalFilename: item.originalFilename,
    suggestedFilename: `${slug}.${outExt}`,
    slug,
    extensionValid,
    warnings,
    recommendations,
  };
}

export async function generateOptionalAiAltText(
  imageBase64: string,
  mimeType: string,
  contextHint?: string,
): Promise<{ supported: boolean; altText: string | null; note: string }> {
  if (!env.openAiApiKey) {
    return {
      supported: false,
      altText: null,
      note: 'AI alt-text generation is disabled because no AI API key is configured on the server.',
    };
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.openAiApiKey}`,
    },
    body: JSON.stringify({
      model: env.openAiAltModel,
      max_tokens: 90,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Write concise, accurate, accessible HTML alt text (max 125 characters, no keyword stuffing, no "image of" prefix).${contextHint ? ` Context: ${contextHint}` : ''}`,
            },
            {
              type: 'image_url',
              image_url: {
                url: `data:${mimeType};base64,${imageBase64}`,
              },
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    return {
      supported: true,
      altText: null,
      note: 'Configured AI provider returned an error while generating alt text.',
    };
  }

  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content?.trim() ?? null;
  return {
    supported: true,
    altText: text,
    note: text ? 'Generated via configured AI provider.' : 'Empty response from AI provider.',
  };
}
