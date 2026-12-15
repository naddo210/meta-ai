import { describe, expect, it } from 'vitest';
import { optimize } from 'svgo/browser';
import {
  base64ToBlob,
  detectMagicFormatInBrowser,
  formatBytes,
  sanitizeBaseFilename,
} from './format';
import { TOOLS_REGISTRY } from './toolsRegistry';

describe('client utilities and SVGO browser pipeline', () => {
  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(15 * 1024)).toBe('15.0 KB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.50 MB');
  });

  it('sanitizes filenames safely without traversal', () => {
    expect(sanitizeBaseFilename('../../secret/photo 01.jpg')).toBe('photo-01');
    expect(sanitizeBaseFilename('IMG_20261215.webp')).toBe('IMG_20261215');
  });

  it('detects magic byte signatures accurately', async () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(await detectMagicFormatInBrowser(new Blob([pngHeader]))).toBe('png');

    const jpgHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    expect(await detectMagicFormatInBrowser(new Blob([jpgHeader]))).toBe('jpeg');

    const bogus = new Blob(['not an image']);
    expect(await detectMagicFormatInBrowser(bogus)).toBeNull();
  });

  it('roundtrips Base64 to Blob cleanly', async () => {
    const sample = 'iVBORw0KGgo=';
    const blob = base64ToBlob(`data:image/png;base64,${sample}`, 'image/png');
    expect(blob.size).toBe(8);
    expect(await detectMagicFormatInBrowser(blob)).toBe('png');
  });

  it('optimizes SVG in browser via SVGO while preserving viewBox and stripping scripts', () => {
    const dirty =
      '<!-- cmt --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>alert(1)</script><rect x="2.000" y="2.000" width="20.000" height="20.000" fill="#2563eb"/></svg>';
    const res = optimize(dirty, {
      multipass: true,
      plugins: [{ name: 'preset-default', params: { floatPrecision: 2 } }, 'removeScripts'],
    });
    expect(res.data).toContain('viewBox="0 0 24 24"');
    expect(res.data).not.toContain('<script');
    expect(res.data.length).toBeLessThan(dirty.length);
  });

  it('exposes all 13 public tool routes with zero auth/login routes', () => {
    expect(TOOLS_REGISTRY.length).toBe(13);
    for (const tool of TOOLS_REGISTRY) {
      expect(tool.path).not.toMatch(/login|signup|auth|pricing|account/i);
    }
  });
});
