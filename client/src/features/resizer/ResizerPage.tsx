import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import { Archive, Download, Link2, Link2Off, Loader2, Maximize2, Plus } from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button, cn } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Slider, Switch } from '@/components/ui/Controls';
import { usePageSeo } from '@/hooks/usePageSeo';
import { postFormDataForBlob } from '@/services/apiClient';
import { canBrowserEncodeMime, runImageWorker } from '@/services/browserImageEngine';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { downloadBlob, formatBytes, sanitizeBaseFilename } from '@/utils/format';

interface DimensionPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

const RESIZE_PRESETS: DimensionPreset[] = [
  { id: 'hero', label: 'Hero Banner', width: 1920, height: 1080 },
  { id: 'thumb', label: 'Web Thumbnail', width: 400, height: 300 },
  { id: 'blog', label: 'Blog / OG Image', width: 1200, height: 630 },
  { id: 'product', label: 'Product Square', width: 1000, height: 1000 },
  { id: 'avatar', label: 'Profile Avatar', width: 512, height: 512 },
  { id: 'ig-post', label: 'Instagram Post', width: 1080, height: 1080 },
  { id: 'ig-story', label: 'Instagram Story', width: 1080, height: 1920 },
  { id: 'yt-thumb', label: 'YouTube Thumb', width: 1280, height: 720 },
];

type FitMode = 'inside' | 'contain' | 'cover' | 'fill';
type OutFmt = 'webp' | 'jpeg' | 'png' | 'avif';

interface GeneratedVariant {
  id: string;
  label: string;
  filename: string;
  width: number;
  height: number;
  size: number;
  blob: Blob;
  previewUrl: string;
}

export function ResizerPage() {
  usePageSeo({
    title: 'Image Resizer — Resize, Crop & Generate Multiple Sizes',
    description:
      'Resize images by pixels, percentage, or social/web presets. Supports aspect ratio lock, contain/cover/crop modes, bulk sizing, and live previews.',
    path: '/image-resizer',
  });

  const { files, activeFileId, addFiles, setActiveFile, recordOperation } = useWorkspaceStore();
  const activeFile = files.find((f) => f.id === activeFileId) ?? files[0] ?? null;

  const [mode, setMode] = useState<'custom' | 'percentage' | 'multi'>('custom');
  const [width, setWidth] = useState<number>(1200);
  const [height, setHeight] = useState<number>(800);
  const [lockAspect, setLockAspect] = useState(true);
  const [percentage, setPercentage] = useState(50);
  const [fit, setFit] = useState<FitMode>('inside');
  const [position, setPosition] = useState<'center' | 'top' | 'bottom' | 'left' | 'right'>('center');
  const [backgroundColor, setBackgroundColor] = useState('#ffffff');
  const [withoutEnlargement, setWithoutEnlargement] = useState(false);
  const [outputFormat, setOutputFormat] = useState<OutFmt>('webp');
  const [quality, setQuality] = useState(88);
  const [selectedPresets, setSelectedPresets] = useState<string[]>(['hero', 'blog', 'thumb']);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [variants, setVariants] = useState<GeneratedVariant[]>([]);

  useEffect(() => {
    if (activeFile?.width && activeFile?.height) {
      setWidth(activeFile.width);
      setHeight(activeFile.height);
    }
    setVariants((prev) => {
      for (const v of prev) URL.revokeObjectURL(v.previewUrl);
      return [];
    });
  }, [activeFile?.id, activeFile?.width, activeFile?.height]);

  useEffect(() => {
    return () => {
      for (const v of variants) URL.revokeObjectURL(v.previewUrl);
    };
  }, [variants]);

  const handleWidthChange = (nextW: number) => {
    setWidth(nextW);
    if (lockAspect && activeFile?.width && activeFile?.height && nextW > 0) {
      setHeight(Math.max(1, Math.round((activeFile.height / activeFile.width) * nextW)));
    }
  };

  const handleHeightChange = (nextH: number) => {
    setHeight(nextH);
    if (lockAspect && activeFile?.width && activeFile?.height && nextH > 0) {
      setWidth(Math.max(1, Math.round((activeFile.width / activeFile.height) * nextH)));
    }
  };

  const resizeSingleSpec = async (
    file: File,
    spec: { label: string; width?: number; height?: number; percentage?: number },
  ): Promise<GeneratedVariant> => {
    const ext = outputFormat === 'jpeg' ? 'jpg' : outputFormat;
    const targetMime =
      outputFormat === 'jpeg'
        ? 'image/jpeg'
        : outputFormat === 'png'
          ? 'image/png'
          : outputFormat === 'webp'
            ? 'image/webp'
            : null;

    const browserSupported = targetMime ? await canBrowserEncodeMime(targetMime) : false;

    if (browserSupported && targetMime && file.type !== 'image/tiff') {
      const workerRes = await runImageWorker<{
        blob: Blob;
        outputWidth: number;
        outputHeight: number;
      }>({
        type: 'resize',
        file,
        width: spec.width,
        height: spec.height,
        percentage: spec.percentage,
        fit,
        position,
        backgroundColor,
        withoutEnlargement,
        targetMime,
        quality,
      });

      const filename = `${sanitizeBaseFilename(file.name)}-${workerRes.outputWidth}x${workerRes.outputHeight}.${ext}`;
      return {
        id: `${spec.label}-${Math.random().toString(36).slice(2, 7)}`,
        label: spec.label,
        filename,
        width: workerRes.outputWidth,
        height: workerRes.outputHeight,
        size: workerRes.blob.size,
        blob: workerRes.blob,
        previewUrl: URL.createObjectURL(workerRes.blob),
      };
    }

    const form = new FormData();
    form.append('file', file);
    if (spec.width) form.append('width', String(spec.width));
    if (spec.height) form.append('height', String(spec.height));
    if (spec.percentage) form.append('percentage', String(spec.percentage));
    form.append('fit', fit);
    form.append('position', position);
    form.append('backgroundColor', backgroundColor);
    form.append('withoutEnlargement', String(withoutEnlargement));
    form.append('outputFormat', outputFormat);
    form.append('quality', String(quality));

    const { blob, meta } = await postFormDataForBlob<{
      outputWidth: number;
      outputHeight: number;
      filename: string;
    }>('/api/resize', form);

    const outW = meta?.outputWidth ?? spec.width ?? 0;
    const outH = meta?.outputHeight ?? spec.height ?? 0;
    return {
      id: `${spec.label}-${Math.random().toString(36).slice(2, 7)}`,
      label: spec.label,
      filename: `${sanitizeBaseFilename(file.name)}-${outW}x${outH}.${ext}`,
      width: outW,
      height: outH,
      size: blob.size,
      blob,
      previewUrl: URL.createObjectURL(blob),
    };
  };

  const handleGenerate = async () => {
    if (!activeFile) return;
    setProcessing(true);
    setError(null);
    for (const prev of variants) URL.revokeObjectURL(prev.previewUrl);
    setVariants([]);

    try {
      const specs =
        mode === 'multi'
          ? RESIZE_PRESETS.filter((p) => selectedPresets.includes(p.id)).map((p) => ({
              label: p.label,
              width: p.width,
              height: p.height,
            }))
          : mode === 'percentage'
            ? [{ label: `${percentage}% Scale`, percentage }]
            : [{ label: `${width}×${height}`, width, height }];

      if (specs.length === 0) {
        throw new Error('Select at least one preset size.');
      }

      const out: GeneratedVariant[] = [];
      for (const spec of specs) {
        const res = await resizeSingleSpec(activeFile.file, spec);
        out.push(res);
        recordOperation({
          tool: 'Image Resizer',
          filename: res.filename,
          originalSize: activeFile.size,
          outputSize: res.size,
          percentSaved: Number((((activeFile.size - res.size) / activeFile.size) * 100).toFixed(2)),
          engine: outputFormat === 'avif' ? 'server' : 'browser',
        });
      }
      setVariants(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resize failed.');
    } finally {
      setProcessing(false);
    }
  };

  const downloadAllZip = async () => {
    const zip = new JSZip();
    for (const v of variants) {
      zip.file(v.filename, v.blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${sanitizeBaseFilename(activeFile?.name ?? 'resized')}-sizes.zip`);
  };

  return (
    <ToolWorkspaceShell
      title="Image Resizer"
      description="Resize by custom pixels, percentage, or web/social presets. Supports aspect lock, center cropping, and multi-dimension generation."
      executionMode="Local · Browser"
      privacyNote="Resizing to JPEG, PNG, and WebP runs locally inside a browser Web Worker. AVIF output routes via Sharp."
    >
      {!activeFile ? (
        <DropZone
          onFilesAccepted={async (accepted) => {
            const added = await addFiles(accepted);
            if (added[0]) setActiveFile(added[0].id);
          }}
          title="Drop an image to resize"
          subtitle="Generate exact dimensions or multiple responsive presets from a single upload."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Maximize2 className="h-4 w-4 text-accent" />
                Dimensions &amp; Crop Settings
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'custom', label: 'Custom px' },
                    { id: 'percentage', label: 'Percentage' },
                    { id: 'multi', label: 'Multi-Preset' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMode(tab.id)}
                    className={cn(
                      'rounded-lg border px-2 py-2 text-xs font-medium',
                      mode === tab.id
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-border-subtle bg-bg-secondary text-text-secondary',
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {mode === 'custom' && (
                <div className="space-y-3 rounded-lg border border-border-subtle bg-bg-secondary/50 p-3.5">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                    <div>
                      <label className="text-[11px] font-medium text-text-muted">Width (px)</label>
                      <input
                        type="number"
                        min={1}
                        max={12000}
                        value={width}
                        onChange={(e) => handleWidthChange(Number(e.target.value))}
                        className="mt-1 h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 font-mono text-sm"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setLockAspect((v) => !v)}
                      title={lockAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                    >
                      {lockAspect ? (
                        <Link2 className="h-4 w-4 text-accent" />
                      ) : (
                        <Link2Off className="h-4 w-4 text-text-muted" />
                      )}
                    </Button>
                    <div>
                      <label className="text-[11px] font-medium text-text-muted">Height (px)</label>
                      <input
                        type="number"
                        min={1}
                        max={12000}
                        value={height}
                        onChange={(e) => handleHeightChange(Number(e.target.value))}
                        className="mt-1 h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 font-mono text-sm"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {RESIZE_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setLockAspect(false);
                          setWidth(p.width);
                          setHeight(p.height);
                        }}
                        className="rounded-md border border-border-subtle bg-bg-primary px-2 py-1 text-[11px] text-text-secondary hover:border-accent"
                      >
                        {p.label} ({p.width}×{p.height})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {mode === 'percentage' && (
                <div className="space-y-3 rounded-lg border border-border-subtle bg-bg-secondary/50 p-3.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium">Scale Percentage</span>
                    <span className="font-mono text-accent">{percentage}%</span>
                  </div>
                  <Slider value={percentage} min={5} max={200} onValueChange={setPercentage} />
                  <div className="flex gap-1.5">
                    {[25, 50, 75, 100, 150].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setPercentage(pct)}
                        className={cn(
                          'rounded-md border px-2 py-1 font-mono text-[11px]',
                          percentage === pct
                            ? 'border-accent bg-accent text-white'
                            : 'border-border-subtle bg-bg-primary text-text-secondary',
                        )}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {mode === 'multi' && (
                <div className="space-y-2 rounded-lg border border-border-subtle bg-bg-secondary/50 p-3.5">
                  <p className="text-xs font-medium text-text-primary">
                    Select presets to generate simultaneously
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    {RESIZE_PRESETS.map((p) => {
                      const active = selectedPresets.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-center justify-between rounded-md border border-border-subtle bg-bg-primary px-3 py-1.5 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={active}
                              onChange={() =>
                                setSelectedPresets((prev) =>
                                  prev.includes(p.id)
                                    ? prev.filter((id) => id !== p.id)
                                    : [...prev, p.id],
                                )
                              }
                              className="accent-accent"
                            />
                            <span>{p.label}</span>
                          </div>
                          <span className="font-mono text-[11px] text-text-muted">
                            {p.width}×{p.height}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-text-secondary">Fit / Crop Mode</label>
                  <select
                    value={fit}
                    onChange={(e) => setFit(e.target.value as FitMode)}
                    className="mt-1 h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs"
                  >
                    <option value="inside">Fit Inside (Proportional)</option>
                    <option value="cover">Center Crop (Cover)</option>
                    <option value="contain">Contain (Pad Background)</option>
                    <option value="fill">Stretch Fill Exact</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-text-secondary">Output Format</label>
                  <select
                    value={outputFormat}
                    onChange={(e) => setOutputFormat(e.target.value as OutFmt)}
                    className="mt-1 h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs"
                  >
                    <option value="webp">WebP</option>
                    <option value="jpeg">JPEG</option>
                    <option value="png">PNG</option>
                    <option value="avif">AVIF</option>
                  </select>
                </div>
              </div>

              {fit === 'cover' && (
                <div>
                  <label className="text-xs font-medium text-text-secondary">Crop Anchor</label>
                  <select
                    value={position}
                    onChange={(e) => setPosition(e.target.value as typeof position)}
                    className="mt-1 h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs"
                  >
                    <option value="center">Center</option>
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                  </select>
                </div>
              )}

              {(fit === 'contain' || outputFormat === 'jpeg') && (
                <div className="flex items-center justify-between rounded-lg bg-bg-secondary px-3 py-2 text-xs">
                  <span>Background fill</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={backgroundColor}
                      onChange={(e) => setBackgroundColor(e.target.value)}
                      className="h-6 w-8 cursor-pointer rounded border border-border-subtle"
                    />
                    <span className="font-mono">{backgroundColor}</span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-xs">
                <span>Prevent upscaling beyond original</span>
                <Switch
                  checked={withoutEnlargement}
                  onCheckedChange={setWithoutEnlargement}
                />
              </div>

              {outputFormat !== 'png' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span>Quality</span>
                    <span className="font-mono text-accent">{quality}%</span>
                  </div>
                  <Slider value={quality} min={20} max={100} onValueChange={setQuality} />
                </div>
              )}

              {error && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-700">
                  {error}
                </p>
              )}

              <Button className="w-full" onClick={handleGenerate} disabled={processing}>
                {processing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Resizing…
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    {mode === 'multi'
                      ? `Generate ${selectedPresets.length} Sizes`
                      : 'Resize Image'}
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>
                {variants.length > 0 ? 'Resized Output Preview' : 'Original Source Preview'}
              </CardTitle>
              {variants.length > 1 && (
                <Button size="sm" onClick={downloadAllZip}>
                  <Archive className="h-3.5 w-3.5" />
                  Download All ZIP
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {variants.length === 0 ? (
                <div className="space-y-2">
                  <div className="checkerboard-bg flex h-80 items-center justify-center overflow-hidden rounded-lg border border-border-subtle">
                    <img
                      src={activeFile.previewUrl}
                      alt={activeFile.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <p className="font-mono text-xs text-text-muted">
                    Source: {activeFile.width ?? '?'}×{activeFile.height ?? '?'}px ·{' '}
                    {formatBytes(activeFile.size)}
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {variants.map((v) => (
                    <div
                      key={v.id}
                      className="overflow-hidden rounded-xl border border-border-subtle bg-bg-secondary/40"
                    >
                      <div className="checkerboard-bg flex h-44 items-center justify-center border-b border-border-subtle p-2">
                        <img
                          src={v.previewUrl}
                          alt={v.filename}
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <div className="space-y-2 p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-text-primary">{v.label}</span>
                          <Badge>{formatBytes(v.size)}</Badge>
                        </div>
                        <p className="truncate font-mono text-[11px] text-text-muted">
                          {v.width}×{v.height}px · {v.filename}
                        </p>
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-full"
                          onClick={() => downloadBlob(v.blob, v.filename)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </ToolWorkspaceShell>
  );
}
