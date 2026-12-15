import exifr from 'exifr';
import { detectMagicFormatInBrowser } from '@/utils/format';

let workerInstance: Worker | null = null;
const pending = new Map<
  string,
  { resolve: (value: any) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/imageWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (event: MessageEvent<{ id: string; ok: boolean; result?: any; error?: string }>) => {
      const entry = pending.get(event.data.id);
      if (!entry) return;
      pending.delete(event.data.id);
      if (event.data.ok) entry.resolve(event.data.result);
      else entry.reject(new Error(event.data.error ?? 'Browser worker failed.'));
    };
    workerInstance.onerror = () => {
      for (const [, entry] of pending) {
        entry.reject(new Error('Image worker encountered an unexpected error.'));
      }
      pending.clear();
    };
  }
  return workerInstance;
}

export function runImageWorker<T>(payload: Record<string, unknown>): Promise<T> {
  const worker = getWorker();
  if (!worker) {
    return Promise.reject(new Error('OffscreenCanvas Web Worker not supported in this browser.'));
  }
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...payload, id });
  });
}

export async function canBrowserEncodeMime(mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif'): Promise<boolean> {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 2, 2);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.8));
    if (!blob) return false;
    return blob.type === mime;
  } catch {
    return false;
  }
}

export interface BrowserImageAnalysis {
  width: number;
  height: number;
  aspectRatio: string;
  fileSize: number;
  mimeType: string;
  extension: string;
  detectedFormat: string;
  colorMode: string;
  hasTransparency: boolean;
  pixelCount: number;
  complexityScore: number;
  complexityLabel: 'Low (flat/graphic)' | 'Moderate' | 'High (detailed photo)';
  hasMetadata: boolean;
  metadataKeys: string[];
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export async function analyzeImageLocally(file: File): Promise<BrowserImageAnalysis> {
  const detected = (await detectMagicFormatInBrowser(file)) ?? 'unknown';
  const ext = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() ?? '' : '';

  let width = 0;
  let height = 0;
  let hasTransparency = false;
  let colorMode = 'RGB';
  let complexityScore = 0;

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image in browser.'));
      el.src = url;
    });

    width = img.naturalWidth;
    height = img.naturalHeight;

    const sampleMax = 180;
    const scale = Math.min(1, sampleMax / Math.max(1, width, height));
    const sw = Math.max(1, Math.round(width * scale));
    const sh = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, sw, sh);
      const data = ctx.getImageData(0, 0, sw, sh).data;
      let hasColorDiff = false;
      let diffSum = 0;
      let samples = 0;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a < 252) hasTransparency = true;
        if (Math.abs(r - g) > 4 || Math.abs(g - b) > 4) hasColorDiff = true;
        if (i + 4 < data.length) {
          const lum1 = 0.299 * r + 0.587 * g + 0.114 * b;
          const lum2 = 0.299 * data[i + 4] + 0.587 * data[i + 5] + 0.114 * data[i + 6];
          diffSum += Math.abs(lum1 - lum2);
          samples += 1;
        }
      }

      colorMode = hasColorDiff ? (hasTransparency ? 'RGBA' : 'RGB') : hasTransparency ? 'Grayscale + Alpha' : 'Grayscale';
      const avgGradient = samples > 0 ? diffSum / samples : 0;
      complexityScore = Math.min(100, Math.round((avgGradient / 45) * 100));
    }
  } finally {
    URL.revokeObjectURL(url);
  }

  let metadataKeys: string[] = [];
  if (detected !== 'svg') {
    try {
      const parsed = await exifr.parse(file, {
        tiff: true,
        exif: true,
        iptc: true,
        xmp: true,
        icc: false,
      });
      if (parsed && typeof parsed === 'object') {
        metadataKeys = Object.keys(parsed);
      }
    } catch {
      metadataKeys = [];
    }
  }

  const divisor = width && height ? gcd(width, height) : 1;
  const aspectRatio = width && height ? `${width / divisor}:${height / divisor}` : 'Unknown';
  const complexityLabel: BrowserImageAnalysis['complexityLabel'] =
    complexityScore < 22
      ? 'Low (flat/graphic)'
      : complexityScore < 55
        ? 'Moderate'
        : 'High (detailed photo)';

  return {
    width,
    height,
    aspectRatio,
    fileSize: file.size,
    mimeType: file.type || (detected !== 'unknown' ? `image/${detected}` : 'application/octet-stream'),
    extension: ext,
    detectedFormat: detected,
    colorMode,
    hasTransparency,
    pixelCount: width * height,
    complexityScore,
    complexityLabel,
    hasMetadata: metadataKeys.length > 0,
    metadataKeys,
  };
}

export interface ExtractedColor {
  hex: string;
  rgb: string;
  hsl: string;
  percentage: number;
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function rgbToHsl(r: number, g: number, b: number): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

export async function extractDominantColors(file: File, count = 6): Promise<ExtractedColor[]> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image for color extraction.'));
      el.src = url;
    });

    const size = 120;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');

    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    // Bucket quantized 5-bit per channel colors and aggregate true pixel sums
    const buckets = new Map<string, { rSum: number; gSum: number; bSum: number; count: number }>();
    let totalOpaque = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
      const cur = buckets.get(key) ?? { rSum: 0, gSum: 0, bSum: 0, count: 0 };
      cur.rSum += r;
      cur.gSum += g;
      cur.bSum += b;
      cur.count += 1;
      buckets.set(key, cur);
      totalOpaque += 1;
    }

    const sorted = Array.from(buckets.values())
      .map((b) => ({
        r: Math.round(b.rSum / b.count),
        g: Math.round(b.gSum / b.count),
        b: Math.round(b.bSum / b.count),
        count: b.count,
      }))
      .sort((a, b) => b.count - a.count);

    // Filter out near-duplicate colors by Euclidean RGB distance
    const selected: typeof sorted = [];
    for (const candidate of sorted) {
      const tooClose = selected.some(
        (s) => Math.hypot(s.r - candidate.r, s.g - candidate.g, s.b - candidate.b) < 42,
      );
      if (!tooClose) {
        selected.push(candidate);
        if (selected.length >= count) break;
      }
    }

    return selected.map((c) => ({
      hex: rgbToHex(c.r, c.g, c.b),
      rgb: `rgb(${c.r}, ${c.g}, ${c.b})`,
      hsl: rgbToHsl(c.r, c.g, c.b),
      percentage: totalOpaque > 0 ? Number(((c.count / totalOpaque) * 100).toFixed(1)) : 0,
    }));
  } finally {
    URL.revokeObjectURL(url);
  }
}
