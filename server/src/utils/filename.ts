import path from 'node:path';

const SAFE_CHAR_RE = /[^a-zA-Z0-9._-]/g;

export function sanitizeBaseName(input: string, fallback = 'image'): string {
  const base = path.basename(input).replace(/\0/g, '');
  const withoutExt = base.replace(/\.[^.]+$/, '');
  const cleaned = withoutExt
    .replace(SAFE_CHAR_RE, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 120);
  return cleaned || fallback;
}

export function sanitizeOutputFilename(baseName: string, extension: string, suffix = ''): string {
  const safeBase = sanitizeBaseName(baseName, 'pixelforge-output');
  const safeExt = extension.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
  const safeSuffix = suffix ? `-${suffix.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  return `${safeBase}${safeSuffix}.${safeExt}`;
}

export function buildContentDisposition(filename: string): string {
  const safeAscii = filename.replace(/["\\\r\n;]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}
