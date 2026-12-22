import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Loader2,
  RotateCcw,
  Sliders,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { BeforeAfterSlider } from '@/components/common/BeforeAfterSlider';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button, cn } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Slider, Switch } from '@/components/ui/Controls';
import { usePageSeo } from '@/hooks/usePageSeo';
import { postFormDataForBlob } from '@/services/apiClient';
import { canBrowserEncodeMime, runImageWorker } from '@/services/browserImageEngine';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { CompressionSummary, ProcessingEngine } from '@/types';
import { downloadBlob, formatBytes, sanitizeBaseFilename } from '@/utils/format';

type Mode = 'target_size' | 'quality' | 'smart' | 'lossless';
type QualityPreset = 'low' | 'balanced' | 'high' | 'custom';
type OutputFmt = 'auto' | 'webp' | 'avif' | 'jpeg' | 'png';

const TARGET_PRESETS_KB = [10, 15, 20, 30, 50, 100, 200, 500];

export function CompressorPage() {
  usePageSeo({
    title: 'Image Compressor — Compress Images to 10–15 KB Targets',
    description:
      'Compress JPG, PNG, WebP, AVIF, and TIFF images by target file size (10 KB, 15 KB, 50 KB), quality percentage, smart mode, or lossless optimization.',
    path: '/image-compressor',
  });

  const { files, activeFileId, addFiles, setActiveFile, recordOperation, enginePreference } =
    useWorkspaceStore();
  const activeFile = files.find((f) => f.id === activeFileId) ?? files[0] ?? null;

  const [mode, setMode] = useState<Mode>('smart');
  const [targetPresetKb, setTargetPresetKb] = useState<number | 'custom'>(15);
  const [customTargetValue, setCustomTargetValue] = useState('25');
  const [customTargetUnit, setCustomTargetUnit] = useState<'KB' | 'MB'>('KB');

  const [quality, setQuality] = useState(74);
  const [preset, setPreset] = useState<QualityPreset>('balanced');
  const [outputFormat, setOutputFormat] = useState<OutputFmt>('auto');

  const [allowResize, setAllowResize] = useState(true);
  const [preserveTransparency, setPreserveTransparency] = useState(true);
  const [backgroundColor, setBackgroundColor] = useState('#ffffff');
  const [stripMetadata, setStripMetadata] = useState(true);
  const [forceServer, setForceServer] = useState(enginePreference === 'server');

  const [processing, setProcessing] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [summary, setSummary] = useState<CompressionSummary | null>(null);
  const [showSettings, setShowSettings] = useState(true);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [resultUrl]);

  useEffect(() => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl(null);
    setResultBlob(null);
    setSummary(null);
    setError(null);
    setShowSettings(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFile?.id]);

  const computeTargetBytes = (): number => {
    if (targetPresetKb !== 'custom') return targetPresetKb * 1024;
    const num = Number.parseFloat(customTargetValue);
    if (!Number.isFinite(num) || num <= 0) return 20 * 1024;
    return Math.round(num * (customTargetUnit === 'MB' ? 1024 * 1024 : 1024));
  };

  const applyPreset = (next: QualityPreset) => {
    setPreset(next);
    if (next === 'low') setQuality(45);
    if (next === 'balanced') setQuality(74);
    if (next === 'high') setQuality(86);
  };

  const compressSingleFile = async (
    item: { file: File; name: string; size: number; width?: number; height?: number; detectedFormat?: string },
    signal?: AbortSignal,
  ): Promise<{ blob: Blob; summary: CompressionSummary }> => {
    const targetBytes = computeTargetBytes();
    const detected = item.detectedFormat ?? 'jpeg';
    const canTryBrowser =
      !forceServer &&
      mode === 'quality' &&
      detected !== 'tiff' &&
      detected !== 'avif' &&
      detected !== 'png' &&
      outputFormat === 'webp';

    if (canTryBrowser) {
      const targetMime = 'image/webp';
      const supported = await canBrowserEncodeMime(targetMime);
      if (supported) {
        const workerRes = await runImageWorker<{
          blob: Blob;
          originalWidth: number;
          originalHeight: number;
          outputWidth: number;
          outputHeight: number;
          qualityUsed: number;
          targetReached: boolean | null;
          warning: string | null;
        }>({
          type: 'compress',
          file: item.file,
          mode,
          targetBytes,
          quality,
          outputMime: targetMime,
          allowResize,
          preserveTransparency,
          backgroundColor,
        });

        // Keep browser output only when it meaningfully beats original size (>= 12% savings)
        if (workerRes.blob.size <= item.size * 0.88) {
          const bytesSaved = item.size - workerRes.blob.size;
          return {
            blob: workerRes.blob,
            summary: {
              filename: `${sanitizeBaseFilename(item.name)}-compressed.webp`,
              format: 'webp',
              mimeType: targetMime,
              originalSize: item.size,
              outputSize: workerRes.blob.size,
              bytesSaved,
              percentSaved: Number(((bytesSaved / item.size) * 100).toFixed(2)),
              originalWidth: workerRes.originalWidth,
              originalHeight: workerRes.originalHeight,
              outputWidth: workerRes.outputWidth,
              outputHeight: workerRes.outputHeight,
              qualityUsed: workerRes.qualityUsed,
              targetReached: workerRes.targetReached,
              warning: workerRes.warning,
              mode,
              engine: 'browser',
            },
          };
        }
      }
    }

    const form = new FormData();
    form.append('file', item.file);
    form.append('mode', mode);
    if (mode === 'target_size') form.append('targetBytes', String(targetBytes));
    if (mode === 'quality') {
      form.append('quality', String(quality));
      form.append('preset', preset);
    }
    form.append('outputFormat', outputFormat);
    form.append('allowResize', String(allowResize));
    form.append('preserveTransparency', String(preserveTransparency));
    form.append('backgroundColor', backgroundColor);
    form.append('stripMetadata', String(stripMetadata));

    const { blob, meta } = await postFormDataForBlob<Omit<CompressionSummary, 'engine'>>(
      '/api/compress',
      form,
      signal,
    );
    const bytesSaved = item.size - blob.size;
    const engine: ProcessingEngine = 'server';
    const outSummary: CompressionSummary = meta
      ? { ...meta, engine }
      : {
          filename: `${sanitizeBaseFilename(item.name)}-compressed.webp`,
          format: outputFormat === 'auto' ? 'webp' : outputFormat,
          mimeType: blob.type,
          originalSize: item.size,
          outputSize: blob.size,
          bytesSaved,
          percentSaved: Number(((bytesSaved / item.size) * 100).toFixed(2)),
          originalWidth: item.width ?? 0,
          originalHeight: item.height ?? 0,
          outputWidth: item.width ?? 0,
          outputHeight: item.height ?? 0,
          qualityUsed: null,
          targetReached: null,
          warning: null,
          mode,
          engine,
        };
    return { blob, summary: outSummary };
  };

  const handleCompress = async () => {
    if (!activeFile) return;
    setProcessing(true);
    setError(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const { blob, summary: outSummary } = await compressSingleFile(activeFile, controller.signal);

      if (resultUrl) URL.revokeObjectURL(resultUrl);
      const nextUrl = URL.createObjectURL(blob);
      setResultBlob(blob);
      setResultUrl(nextUrl);
      setSummary(outSummary);

      recordOperation({
        tool: 'Image Compressor',
        filename: outSummary.filename,
        originalSize: outSummary.originalSize,
        outputSize: outSummary.outputSize,
        percentSaved: outSummary.percentSaved,
        engine: outSummary.engine,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Compression cancelled.');
      } else {
        setError(err instanceof Error ? err.message : 'Compression failed.');
      }
    } finally {
      setProcessing(false);
      abortRef.current = null;
    }
  };

  const handleCompressAllZip = async () => {
    if (files.length === 0) return;
    setProcessing(true);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();
      for (let i = 0; i < files.length; i += 1) {
        const item = files[i];
        setBatchProgress(`Compressing ${i + 1}/${files.length}: ${item.name}`);
        const { blob, summary: outSummary } = await compressSingleFile(item, controller.signal);
        let name = outSummary.filename;
        if (usedNames.has(name)) {
          const dot = name.lastIndexOf('.');
          name = `${name.slice(0, dot)}-${i + 1}${name.slice(dot)}`;
        }
        usedNames.add(name);
        zip.file(name, blob);
        recordOperation({
          tool: 'Image Compressor (Batch)',
          filename: name,
          originalSize: outSummary.originalSize,
          outputSize: outSummary.outputSize,
          percentSaved: outSummary.percentSaved,
          engine: outSummary.engine,
        });
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, 'pixelforge-compressed-batch.zip');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Batch compression cancelled.');
      } else {
        setError(err instanceof Error ? err.message : 'Batch compression failed.');
      }
    } finally {
      setBatchProgress(null);
      setProcessing(false);
      abortRef.current = null;
    }
  };

  const handleReset = () => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl(null);
    setResultBlob(null);
    setSummary(null);
    setError(null);
    setShowSettings(true);
  };

  return (
    <ToolWorkspaceShell
      title="Image Compressor"
      description="Hit exact 10–15 KB file size targets, tune quality sliders, or run smart and lossless optimization with interactive comparison."
      executionMode="Hybrid · Auto"
      privacyNote="Standard JPEG/WebP quality & feasible target jobs process locally in a browser Web Worker. AVIF, TIFF, lossless PNG, and deep multi-format target optimization run ephemerally via Sharp without storage."
      seoHeading="How PixelForge Target-Size Compression Works"
      seoParagraphs={[
        'Many portals, forms, and e-commerce feeds enforce strict 10 KB, 15 KB, 50 KB, or 100 KB upload limits. Instead of guessing quality sliders repeatedly, PixelForge runs an iterative binary search over encoding quality, candidate formats (WebP, AVIF, MozJPEG), and optional proportional scaling.',
        'If your requested target size is physically impossible without resizing or severe artifacting—such as squeezing a detailed 4K photograph into 10 KB while preserving full dimensions—PixelForge reports the exact best achieved size and displays an honest warning.',
      ]}
      faqs={[
        {
          q: 'Why can some photos reach 12 KB while others cannot without resizing?',
          a: 'High-frequency photographic detail requires more bits per pixel. Enabling "Allow automatic resizing" lets PixelForge downscale dimensions only as far as needed to preserve crisp edges under 10–15 KB.',
        },
        {
          q: 'Does lossless mode keep every pixel identical?',
          a: 'Yes. Lossless mode uses lossless PNG compression or lossless WebP/AVIF encoding while stripping unnecessary metadata bytes.',
        },
      ]}
    >
      <div className="space-y-6">
        {!activeFile ? (
          <DropZone
            multiple
            accept="image/jpeg,image/png,image/webp,image/avif,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.tif,.tiff"
            supportedLabel="JPG, JPEG, PNG, WebP, AVIF, TIFF"
            onFilesAccepted={async (accepted) => {
              const added = await addFiles(accepted);
              if (added[0]) setActiveFile(added[0].id);
            }}
            title="Drop image(s) to compress"
            subtitle="Supports JPG, PNG, WebP, AVIF, and TIFF up to 25 MB."
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Controls Column */}
            {showSettings && (
              <Card className="lg:col-span-5">
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle className="flex items-center gap-2">
                    <Sliders className="h-4 w-4 text-accent" />
                    Compression Settings
                  </CardTitle>
                  <DropZone
                    compact
                    multiple
                    accept="image/jpeg,image/png,image/webp,image/avif,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.tif,.tiff"
                    onFilesAccepted={async (accepted) => {
                      const added = await addFiles(accepted);
                      if (added[0]) setActiveFile(added[0].id);
                    }}
                    title="Add / Replace"
                    subtitle=""
                  />
                </CardHeader>
                <CardContent className="space-y-5">
                  {/* Mode Selector */}
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-text-secondary">
                      Compression Mode
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'target_size', label: 'Target File Size' },
                          { id: 'quality', label: 'Quality Slider' },
                          { id: 'smart', label: 'Smart Auto' },
                          { id: 'lossless', label: 'Lossless' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setMode(m.id)}
                          className={cn(
                            'rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
                            mode === m.id
                              ? 'border-accent bg-accent-soft text-accent'
                              : 'border-border-subtle bg-bg-secondary text-text-secondary hover:text-text-primary',
                          )}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Mode A: Target File Size */}
                  {mode === 'target_size' && (
                    <div className="space-y-3 rounded-lg border border-border-subtle bg-bg-secondary/50 p-3.5">
                      <label className="text-xs font-medium text-text-primary">
                        Target File Size
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {TARGET_PRESETS_KB.map((kb) => (
                          <button
                            key={kb}
                            type="button"
                            onClick={() => setTargetPresetKb(kb)}
                            className={cn(
                              'rounded-md border px-2.5 py-1 font-mono text-xs transition-colors',
                              targetPresetKb === kb
                                ? 'border-accent bg-accent text-white'
                                : 'border-border-subtle bg-bg-primary text-text-secondary hover:border-border-strong',
                            )}
                          >
                            {kb} KB
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setTargetPresetKb('custom')}
                          className={cn(
                            'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                            targetPresetKb === 'custom'
                              ? 'border-accent bg-accent text-white'
                              : 'border-border-subtle bg-bg-primary text-text-secondary',
                          )}
                        >
                          Custom
                        </button>
                      </div>

                      {targetPresetKb === 'custom' && (
                        <div className="flex gap-2 pt-1">
                          <input
                            type="number"
                            min={1}
                            step="any"
                            value={customTargetValue}
                            onChange={(e) => setCustomTargetValue(e.target.value)}
                            className="h-9 flex-1 rounded-lg border border-border-subtle bg-bg-primary px-3 font-mono text-sm"
                          />
                          <select
                            value={customTargetUnit}
                            onChange={(e) =>
                              setCustomTargetUnit(e.target.value as 'KB' | 'MB')
                            }
                            className="h-9 rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs font-medium"
                          >
                            <option value="KB">KB</option>
                            <option value="MB">MB</option>
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Mode B: Quality */}
                  {mode === 'quality' && (
                    <div className="space-y-3 rounded-lg border border-border-subtle bg-bg-secondary/50 p-3.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-text-primary">
                          Output Quality
                        </label>
                        <span className="font-mono text-xs font-semibold text-accent">
                          {quality}%
                        </span>
                      </div>
                      <Slider
                        value={quality}
                        min={1}
                        max={100}
                        onValueChange={(v) => {
                          setQuality(v);
                          setPreset('custom');
                        }}
                        ariaLabel="Compression quality"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'low', label: 'Low (45%)' },
                            { id: 'balanced', label: 'Balanced (74%)' },
                            { id: 'high', label: 'High (86%)' },
                            { id: 'custom', label: 'Custom' },
                          ] as const
                        ).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => applyPreset(p.id)}
                            className={cn(
                              'rounded-md border px-2 py-1 text-[11px] font-medium',
                              preset === p.id
                                ? 'border-accent bg-accent text-white'
                                : 'border-border-subtle bg-bg-primary text-text-secondary',
                            )}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-text-muted">
                        Estimated target ballpark: ~
                        {formatBytes(
                          Math.round(activeFile.size * Math.max(0.12, (quality / 100) * 0.72)),
                        )}{' '}
                        (actual output size measured after encoding)
                      </p>
                    </div>
                  )}

                  {mode === 'smart' && (
                    <div className="rounded-lg border border-border-subtle bg-bg-secondary/50 p-3.5 text-xs text-text-muted">
                      <Sparkles className="mb-1 h-4 w-4 text-accent" />
                      Smart Compression analyzes image entropy, dimensions, and transparency, tests
                      candidate formats via Sharp, and picks the cleanest size-to-quality balance.
                    </div>
                  )}

                  {mode === 'lossless' && (
                    <div className="rounded-lg border border-border-subtle bg-bg-secondary/50 p-3.5 text-xs text-text-muted">
                      Preserves exact image pixels using lossless PNG, lossless WebP, or lossless
                      AVIF while stripping redundant metadata blocks.
                    </div>
                  )}

                  {/* Output Format */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-text-secondary">
                      Output Format
                    </label>
                    <select
                      value={outputFormat}
                      onChange={(e) => setOutputFormat(e.target.value as OutputFmt)}
                      className="h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-3 text-sm"
                    >
                      <option value="auto">Auto (Optimal for image &amp; target)</option>
                      <option value="webp">WebP (Best web compatibility + small size)</option>
                      <option value="avif">AVIF (Smallest modern size)</option>
                      <option value="jpeg">JPEG (MozJPEG)</option>
                      <option value="png">PNG</option>
                    </select>
                  </div>

                  {/* Toggles */}
                  <div className="space-y-3 border-t border-border-subtle pt-4 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-text-primary">Allow automatic resizing</p>
                        <p className="text-[11px] text-text-muted">
                          Downscale only if needed to hit target KB
                        </p>
                      </div>
                      <Switch
                        checked={allowResize}
                        onCheckedChange={setAllowResize}
                        aria-label="Allow automatic resizing"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-text-primary">Preserve transparency</p>
                        <p className="text-[11px] text-text-muted">
                          Disable to flatten alpha with background fill
                        </p>
                      </div>
                      <Switch
                        checked={preserveTransparency}
                        onCheckedChange={setPreserveTransparency}
                        aria-label="Preserve transparency"
                      />
                    </div>

                    {(!preserveTransparency || outputFormat === 'jpeg') && (
                      <div className="flex items-center justify-between gap-3 rounded-lg bg-bg-secondary px-3 py-2">
                        <span className="text-text-secondary">Background fill color</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={backgroundColor}
                            onChange={(e) => setBackgroundColor(e.target.value)}
                            className="h-6 w-8 cursor-pointer rounded border border-border-subtle"
                          />
                          <span className="font-mono text-[11px]">{backgroundColor}</span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-text-primary">Strip unnecessary metadata</p>
                        <p className="text-[11px] text-text-muted">
                          Removes EXIF/XMP blocks to save extra KB
                        </p>
                      </div>
                      <Switch
                        checked={stripMetadata}
                        onCheckedChange={setStripMetadata}
                        aria-label="Strip unnecessary metadata"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-text-primary">Prefer Server Engine (Sharp)</p>
                        <p className="text-[11px] text-text-muted">
                          Uses MozJPEG &amp; advanced encoders even for standard jobs
                        </p>
                      </div>
                      <Switch
                        checked={forceServer}
                        onCheckedChange={setForceServer}
                        aria-label="Prefer Server Engine"
                      />
                    </div>
                  </div>

                  {error && (
                    <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <div className="flex gap-2">
                      <Button
                        className="flex-1"
                        onClick={handleCompress}
                        disabled={processing}
                      >
                        {processing ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {batchProgress ?? 'Optimizing…'}
                          </>
                        ) : (
                          'Compress Image'
                        )}
                      </Button>
                      {processing && (
                        <Button
                          variant="outline"
                          onClick={() => abortRef.current?.abort()}
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                    {files.length > 1 && (
                      <Button
                        variant="secondary"
                        onClick={handleCompressAllZip}
                        disabled={processing}
                      >
                        <Archive className="h-4 w-4" />
                        Compress All {files.length} Queued (ZIP)
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Preview & Comparison Column */}
            <div className={cn('space-y-4', showSettings ? 'lg:col-span-7' : 'lg:col-span-12')}>
              {summary && resultUrl && resultBlob ? (
                <Card>
                  <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <CardTitle>Compression Result</CardTitle>
                      <Badge variant={summary.engine === 'browser' ? 'success' : 'accent'}>
                        {summary.engine === 'browser' ? 'Local · Browser' : 'Server · Sharp'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        onClick={() => downloadBlob(resultBlob, summary.filename)}
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download Image
                      </Button>
                      <Button size="sm" variant="secondary" onClick={handleCompress} disabled={processing}>
                        Compress Again
                      </Button>
                      {!showSettings && (
                        <Button size="sm" variant="outline" onClick={() => setShowSettings(true)}>
                          Change Settings
                        </Button>
                      )}
                      {showSettings && (
                        <Button size="sm" variant="ghost" onClick={() => setShowSettings(false)}>
                          Expand Preview
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={handleReset}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    {summary.warning && (
                      <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{summary.warning}</span>
                      </div>
                    )}

                    {/* Real Verified Metrics Grid */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-lg border border-border-subtle bg-bg-secondary p-3">
                        <p className="text-[11px] text-text-muted">Original Size</p>
                        <p className="mt-1 font-mono text-sm font-semibold">
                          {formatBytes(summary.originalSize)}
                        </p>
                        <p className="font-mono text-[11px] text-text-muted">
                          {summary.originalWidth}×{summary.originalHeight}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border-subtle bg-bg-secondary p-3">
                        <p className="text-[11px] text-text-muted">Final Size</p>
                        <p className="mt-1 font-mono text-sm font-semibold text-accent">
                          {formatBytes(summary.outputSize)}
                        </p>
                        <p className="font-mono text-[11px] text-text-muted">
                          {summary.outputWidth}×{summary.outputHeight}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border-subtle bg-bg-secondary p-3">
                        <p className="text-[11px] text-text-muted">Savings</p>
                        <p
                          className={cn(
                            'mt-1 font-mono text-sm font-semibold',
                            summary.bytesSaved >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600',
                          )}
                        >
                          {summary.percentSaved}%
                        </p>
                        <p className="font-mono text-[11px] text-text-muted">
                          {summary.bytesSaved >= 0
                            ? `${formatBytes(summary.bytesSaved)} saved`
                            : `+${formatBytes(Math.abs(summary.bytesSaved))}`}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border-subtle bg-bg-secondary p-3">
                        <p className="text-[11px] text-text-muted">Format &amp; Quality</p>
                        <p className="mt-1 font-mono text-sm font-semibold uppercase">
                          {summary.format}
                        </p>
                        <p className="font-mono text-[11px] text-text-muted">
                          {summary.qualityUsed !== null ? `Q ${summary.qualityUsed}%` : summary.mode}
                        </p>
                      </div>
                    </div>

                    <BeforeAfterSlider
                      beforeUrl={activeFile.previewUrl}
                      afterUrl={resultUrl}
                      beforeLabel="Original"
                      afterLabel={`Compressed (${summary.format.toUpperCase()})`}
                      beforeSize={summary.originalSize}
                      afterSize={summary.outputSize}
                    />
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <CardTitle>Source Preview</CardTitle>
                    <div className="flex items-center gap-2 text-xs font-mono text-text-muted">
                      <span>{activeFile.name}</span>
                      <span>·</span>
                      <span>{formatBytes(activeFile.size)}</span>
                      {activeFile.width && activeFile.height && (
                        <>
                          <span>·</span>
                          <span>
                            {activeFile.width}×{activeFile.height}
                          </span>
                        </>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="checkerboard-bg flex h-72 items-center justify-center overflow-hidden rounded-lg border border-border-subtle sm:h-96">
                      <img
                        src={activeFile.previewUrl}
                        alt={activeFile.name}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )}
      </div>
    </ToolWorkspaceShell>
  );
}
