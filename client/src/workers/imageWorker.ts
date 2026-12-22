/// <reference lib="webworker" />

export type WorkerAction =
  | {
      id: string;
      type: 'compress';
      file: Blob;
      mode: 'target_size' | 'quality' | 'smart';
      targetBytes?: number;
      quality: number;
      outputMime: 'image/jpeg' | 'image/webp' | 'image/png';
      allowResize: boolean;
      preserveTransparency: boolean;
      backgroundColor: string;
    }
  | {
      id: string;
      type: 'convert';
      file: Blob;
      targetMime: 'image/jpeg' | 'image/png' | 'image/webp';
      quality: number;
      flattenTransparency: boolean;
      backgroundColor: string;
    }
  | {
      id: string;
      type: 'resize';
      file: Blob;
      width?: number;
      height?: number;
      percentage?: number;
      fit: 'inside' | 'contain' | 'cover' | 'fill' | 'outside';
      position: 'center' | 'top' | 'bottom' | 'left' | 'right';
      backgroundColor: string;
      withoutEnlargement: boolean;
      targetMime: 'image/jpeg' | 'image/png' | 'image/webp';
      quality: number;
    };

async function encodeBitmap(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  mime: string,
  quality: number,
  flattenBg?: string,
): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D OffscreenCanvas context unavailable.');

  if (flattenBg) {
    ctx.fillStyle = flattenBg;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  const blob = await canvas.convertToBlob({ type: mime, quality });
  if (blob.type !== mime) {
    throw new Error(`Browser encoder does not natively support ${mime}.`);
  }
  return blob;
}

function hasBitmapAlpha(bitmap: ImageBitmap): boolean {
  const sampleW = Math.min(bitmap.width, 160);
  const sampleH = Math.min(bitmap.height, 160);
  const canvas = new OffscreenCanvas(sampleW, sampleH);
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.drawImage(bitmap, 0, 0, sampleW, sampleH);
  const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 252) return true;
  }
  return false;
}

self.onmessage = async (event: MessageEvent<WorkerAction>) => {
  const msg = event.data;
  try {
    const bitmap = await createImageBitmap(msg.file);
    const origW = bitmap.width;
    const origH = bitmap.height;

    if (msg.type === 'convert') {
      const alpha = hasBitmapAlpha(bitmap);
      const needsFlatten = alpha && (msg.targetMime === 'image/jpeg' || msg.flattenTransparency);
      const blob = await encodeBitmap(
        bitmap,
        origW,
        origH,
        msg.targetMime,
        msg.quality / 100,
        needsFlatten ? msg.backgroundColor : undefined,
      );
      bitmap.close();
      self.postMessage({
        id: msg.id,
        ok: true,
        result: {
          blob,
          originalWidth: origW,
          originalHeight: origH,
          outputWidth: origW,
          outputHeight: origH,
          hadAlpha: alpha,
          flattenedTransparency: needsFlatten,
        },
      });
      return;
    }

    if (msg.type === 'resize') {
      let targetW = msg.width;
      let targetH = msg.height;

      if (msg.percentage && msg.percentage > 0) {
        targetW = Math.max(1, Math.round((origW * msg.percentage) / 100));
        targetH = Math.max(1, Math.round((origH * msg.percentage) / 100));
      }

      if (!targetW && !targetH) {
        throw new Error('Missing target dimensions.');
      }

      if (targetW && !targetH) {
        targetH = Math.max(1, Math.round((origH / origW) * targetW));
      } else if (!targetW && targetH) {
        targetW = Math.max(1, Math.round((origW / origH) * targetH));
      }

      let outW = targetW!;
      let outH = targetH!;

      if (msg.withoutEnlargement && (outW > origW || outH > origH)) {
        const downRatio = Math.min(origW / outW, origH / outH);
        outW = Math.max(1, Math.round(outW * downRatio));
        outH = Math.max(1, Math.round(outH * downRatio));
      }

      if (msg.fit === 'inside') {
        const ratio = Math.min(outW / origW, outH / origH);
        const clampedRatio = msg.withoutEnlargement ? Math.min(1, ratio) : ratio;
        outW = Math.max(1, Math.round(origW * clampedRatio));
        outH = Math.max(1, Math.round(origH * clampedRatio));
      } else if (msg.fit === 'outside') {
        const ratio = Math.max(outW / origW, outH / origH);
        outW = Math.max(1, Math.round(origW * ratio));
        outH = Math.max(1, Math.round(origH * ratio));
      }

      const canvas = new OffscreenCanvas(outW, outH);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      const alpha = hasBitmapAlpha(bitmap);
      if (msg.targetMime === 'image/jpeg' || (msg.fit === 'contain' && msg.backgroundColor)) {
        ctx.fillStyle = msg.backgroundColor || '#ffffff';
        ctx.fillRect(0, 0, outW, outH);
      }

      if (msg.fit === 'contain') {
        const scale = Math.min(outW / origW, outH / origH);
        const drawW = Math.round(origW * scale);
        const drawH = Math.round(origH * scale);
        const dx = Math.round((outW - drawW) / 2);
        const dy = Math.round((outH - drawH) / 2);
        ctx.drawImage(bitmap, dx, dy, drawW, drawH);
      } else if (msg.fit === 'cover') {
        const scale = Math.max(outW / origW, outH / origH);
        const srcW = outW / scale;
        const srcH = outH / scale;
        let sx = (origW - srcW) / 2;
        let sy = (origH - srcH) / 2;
        if (msg.position === 'top') sy = 0;
        if (msg.position === 'bottom') sy = origH - srcH;
        if (msg.position === 'left') sx = 0;
        if (msg.position === 'right') sx = origW - srcW;
        ctx.drawImage(bitmap, sx, sy, srcW, srcH, 0, 0, outW, outH);
      } else {
        ctx.drawImage(bitmap, 0, 0, outW, outH);
      }

      const blob = await canvas.convertToBlob({
        type: msg.targetMime,
        quality: msg.quality / 100,
      });
      bitmap.close();
      if (blob.type !== msg.targetMime) {
        throw new Error(`Browser encoder does not support ${msg.targetMime}.`);
      }

      self.postMessage({
        id: msg.id,
        ok: true,
        result: {
          blob,
          originalWidth: origW,
          originalHeight: origH,
          outputWidth: outW,
          outputHeight: outH,
          hadAlpha: alpha,
        },
      });
      return;
    }

    // COMPRESS
    const alpha = hasBitmapAlpha(bitmap);
    const flattenBg =
      alpha && (msg.outputMime === 'image/jpeg' || !msg.preserveTransparency)
        ? msg.backgroundColor
        : undefined;

    if (msg.mode === 'quality' || msg.mode === 'smart') {
      const q = msg.mode === 'smart' ? 78 : msg.quality;
      const blob = await encodeBitmap(bitmap, origW, origH, msg.outputMime, q / 100, flattenBg);
      bitmap.close();
      self.postMessage({
        id: msg.id,
        ok: true,
        result: {
          blob,
          originalWidth: origW,
          originalHeight: origH,
          outputWidth: origW,
          outputHeight: origH,
          qualityUsed: q,
          targetReached: null,
          warning:
            blob.size > msg.file.size
              ? 'Browser canvas output exceeded original size; try WebP or lower quality.'
              : null,
        },
      });
      return;
    }

    // Target size search in worker (prefer quality >= 38 before settling for heavy compression)
    const targetBytes = msg.targetBytes ?? 50 * 1024;
    const scales = msg.allowResize
      ? [1.0, 0.85, 0.72, 0.6, 0.48, 0.38, 0.28, 0.2, 0.14]
      : [1.0];

    let bestCleanUnder: { blob: Blob; w: number; h: number; q: number; scale: number } | null = null;
    let bestAnyUnder: { blob: Blob; w: number; h: number; q: number; scale: number } | null = null;
    let smallest: { blob: Blob; w: number; h: number; q: number; scale: number } | null = null;

    for (const scale of scales) {
      const w = Math.max(48, Math.round(origW * scale));
      const h = Math.max(48, Math.round(origH * scale));
      const floorBlob = await encodeBitmap(bitmap, w, h, msg.outputMime, 0.14, flattenBg);

      if (!smallest || floorBlob.size < smallest.blob.size) {
        smallest = { blob: floorBlob, w, h, q: 14, scale };
      }

      if (floorBlob.size > targetBytes) continue;

      let candidate = { blob: floorBlob, w, h, q: 14, scale };
      let lo = 16;
      let hi = 92;

      for (let i = 0; i < 6 && lo <= hi; i += 1) {
        const mid = Math.floor((lo + hi) / 2);
        const probe = await encodeBitmap(bitmap, w, h, msg.outputMime, mid / 100, flattenBg);
        if (probe.size <= targetBytes) {
          candidate = { blob: probe, w, h, q: mid, scale };
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }

      if (!bestAnyUnder) bestAnyUnder = candidate;
      if (candidate.q >= 38) {
        bestCleanUnder = candidate;
        break;
      }
    }

    const pick = bestCleanUnder ?? bestAnyUnder ?? smallest!;
    bitmap.close();
    const targetReached = pick.blob.size <= targetBytes;

    self.postMessage({
      id: msg.id,
      ok: true,
      result: {
        blob: pick.blob,
        originalWidth: origW,
        originalHeight: origH,
        outputWidth: pick.w,
        outputHeight: pick.h,
        qualityUsed: pick.q,
        targetReached,
        warning: !targetReached
          ? msg.allowResize
            ? 'Target file size could not be reached cleanly in browser mode.'
            : 'Target file size could not be reached while preserving original dimensions.'
          : pick.scale < 0.35 || pick.q < 24
            ? `Target reached by scaling to ${pick.w}×${pick.h}px at ${pick.q}% quality.`
            : null,
      },
    });
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker processing failed.',
    });
  }
};
