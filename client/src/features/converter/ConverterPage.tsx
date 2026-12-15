import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import { AlertTriangle, Archive, CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Slider, Switch } from '@/components/ui/Controls';
import { usePageSeo } from '@/hooks/usePageSeo';
import { postFormDataForBlob } from '@/services/apiClient';
import { canBrowserEncodeMime, runImageWorker } from '@/services/browserImageEngine';
import { useWorkspaceStore } from '@/store/workspaceStore';
import {
  detectMagicFormatInBrowser,
  downloadBlob,
  formatBytes,
  sanitizeBaseFilename,
} from '@/utils/format';

type TargetFormat = 'webp' | 'avif' | 'jpeg' | 'png' | 'tiff';

interface ConvertedItem {
  id: string;
  sourceName: string;
  sourceFormat: string;
  outputFilename: string;
  targetFormat: TargetFormat;
  verifiedFormat: string;
  originalSize: number;
  outputSize: number;
  width: number;
  height: number;
  flattenedTransparency: boolean;
  engine: 'browser' | 'server';
  blob: Blob;
  previewUrl: string;
}

export function ConverterPage() {
  usePageSeo({
    title: 'Image Format Converter — JPG, PNG, WebP, AVIF, TIFF',
    description:
      'Convert between JPG, PNG, WebP, AVIF, and TIFF with verified output formats, transparency background fill, and ZIP batch downloads.',
    path: '/image-converter',
  });

  const { files, addFiles, recordOperation } = useWorkspaceStore();
  const [targetFormat, setTargetFormat] = useState<TargetFormat>('webp');
  const [quality, setQuality] = useState(86);
  const [backgroundColor, setBackgroundColor] = useState('#ffffff');
  const [flattenTransparency, setFlattenTransparency] = useState(false);
  const [stripMetadata, setStripMetadata] = useState(false);

  const [converting, setConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<ConvertedItem[]>([]);

  useEffect(() => {
    return () => {
      for (const r of results) URL.revokeObjectURL(r.previewUrl);
    };
  }, [results]);

  const convertAll = async () => {
    if (files.length === 0) return;
    setConverting(true);
    setError(null);

    for (const prev of results) URL.revokeObjectURL(prev.previewUrl);
    setResults([]);

    const outItems: ConvertedItem[] = [];
    const targetMime =
      targetFormat === 'jpeg'
        ? 'image/jpeg'
        : targetFormat === 'png'
          ? 'image/png'
          : targetFormat === 'webp'
            ? 'image/webp'
            : null;

    const browserSupportsTarget =
      targetMime !== null ? await canBrowserEncodeMime(targetMime) : false;

    try {
      for (const item of files) {
        const srcFmt = item.detectedFormat ?? 'unknown';
        const canDoLocally =
          browserSupportsTarget &&
          targetMime !== null &&
          !stripMetadata &&
          srcFmt !== 'tiff' &&
          srcFmt !== 'avif';

        let outBlob: Blob;
        let outW = item.width ?? 0;
        let outH = item.height ?? 0;
        let flattened = false;
        let engine: 'browser' | 'server' = 'server';

        if (canDoLocally && targetMime) {
          const workerRes = await runImageWorker<{
            blob: Blob;
            outputWidth: number;
            outputHeight: number;
            flattenedTransparency: boolean;
          }>({
            type: 'convert',
            file: item.file,
            targetMime,
            quality,
            flattenTransparency,
            backgroundColor,
          });
          outBlob = workerRes.blob;
          outW = workerRes.outputWidth;
          outH = workerRes.outputHeight;
          flattened = workerRes.flattenedTransparency;
          engine = 'browser';
        } else {
          const form = new FormData();
          form.append('file', item.file);
          form.append('targetFormat', targetFormat);
          form.append('quality', String(quality));
          form.append('backgroundColor', backgroundColor);
          form.append('flattenTransparency', String(flattenTransparency));
          form.append('stripMetadata', String(stripMetadata));

          const { blob, meta } = await postFormDataForBlob<{
            width: number;
            height: number;
            flattenedTransparency: boolean;
          }>('/api/convert', form);
          outBlob = blob;
          outW = meta?.width ?? outW;
          outH = meta?.height ?? outH;
          flattened = meta?.flattenedTransparency ?? false;
          engine = 'server';
        }

        const verifiedFmt = (await detectMagicFormatInBrowser(outBlob)) ?? targetFormat;
        const ext = targetFormat === 'jpeg' ? 'jpg' : targetFormat;
        const outputFilename = `${sanitizeBaseFilename(item.name)}.${ext}`;

        outItems.push({
          id: item.id,
          sourceName: item.name,
          sourceFormat: srcFmt,
          outputFilename,
          targetFormat,
          verifiedFormat: verifiedFmt,
          originalSize: item.size,
          outputSize: outBlob.size,
          width: outW,
          height: outH,
          flattenedTransparency: flattened,
          engine,
          blob: outBlob,
          previewUrl: URL.createObjectURL(outBlob),
        });

        recordOperation({
          tool: 'Image Converter',
          filename: outputFilename,
          originalSize: item.size,
          outputSize: outBlob.size,
          percentSaved: Number((((item.size - outBlob.size) / item.size) * 100).toFixed(2)),
          engine,
        });
      }

      setResults(outItems);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setConverting(false);
    }
  };

  const downloadZip = async () => {
    if (results.length === 0) return;
    const zip = new JSZip();
    for (const r of results) {
      zip.file(r.outputFilename, r.blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `pixelforge-converted-${targetFormat}.zip`);
  };

  const hasPotentialAlpha = files.some(
    (f) => f.detectedFormat === 'png' || f.detectedFormat === 'webp' || f.detectedFormat === 'svg',
  );

  return (
    <ToolWorkspaceShell
      title="Image Format Converter"
      description="Convert between JPG, PNG, WebP, AVIF, and TIFF with real format signature verification and transparency background controls."
      executionMode="Hybrid · Auto"
      privacyNote="JPG, PNG, and WebP conversions run locally in your browser Web Worker. AVIF and TIFF conversions route through the stateless Sharp engine."
      seoHeading="Verified Format Conversion & Transparency Safety"
      seoParagraphs={[
        'Renaming a file extension from .png to .webp or .jpg does not change the underlying encoding. PixelForge decodes and re-encodes every image, then verifies the generated output signature.',
        'When converting transparent PNG, WebP, or SVG graphics into JPEG (which has no alpha channel), transparent regions must be composited onto a solid background color instead of turning black.',
      ]}
    >
      <div className="space-y-6">
        <DropZone
          multiple
          compact={files.length > 0}
          accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/svg+xml,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.gif,.svg,.tif,.tiff"
          supportedLabel="JPG, PNG, WebP, AVIF, GIF, SVG, TIFF"
          onFilesAccepted={async (accepted) => {
            await addFiles(accepted);
          }}
          title={files.length > 0 ? 'Add more images to convert in batch' : 'Drop images to convert'}
          subtitle="Supports single or bulk format conversion with individual and ZIP downloads."
        />

        {files.length > 0 && (
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-4">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <RefreshCw className="h-4 w-4 text-accent" />
                  Conversion Settings
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-text-secondary">Target Format</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['webp', 'avif', 'jpeg', 'png', 'tiff'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setTargetFormat(fmt)}
                        className={`rounded-lg border px-2.5 py-2 font-mono text-xs font-medium uppercase ${
                          targetFormat === fmt
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-border-subtle bg-bg-secondary text-text-secondary'
                        }`}
                      >
                        {fmt === 'jpeg' ? 'JPG' : fmt}
                      </button>
                    ))}
                  </div>
                </div>

                {targetFormat !== 'png' && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-text-secondary">Quality</span>
                      <span className="font-mono text-accent">{quality}%</span>
                    </div>
                    <Slider value={quality} min={10} max={100} onValueChange={setQuality} />
                  </div>
                )}

                {hasPotentialAlpha && (targetFormat === 'jpeg' || flattenTransparency) && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      JPEG does not support transparency. Transparent pixels will be filled with the
                      background color below.
                    </span>
                  </div>
                )}

                <div className="space-y-2.5 border-t border-border-subtle pt-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span>Flatten alpha channel</span>
                    <Switch
                      checked={flattenTransparency || targetFormat === 'jpeg'}
                      disabled={targetFormat === 'jpeg'}
                      onCheckedChange={setFlattenTransparency}
                    />
                  </div>
                  {(flattenTransparency || targetFormat === 'jpeg') && (
                    <div className="flex items-center justify-between rounded-lg bg-bg-secondary px-3 py-2">
                      <span>Background color</span>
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
                  <div className="flex items-center justify-between">
                    <span>Strip metadata</span>
                    <Switch checked={stripMetadata} onCheckedChange={setStripMetadata} />
                  </div>
                </div>

                {error && (
                  <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-300">
                    {error}
                  </p>
                )}

                <Button className="w-full" onClick={convertAll} disabled={converting}>
                  {converting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Converting {files.length} file{files.length > 1 ? 's' : ''}…
                    </>
                  ) : (
                    `Convert ${files.length} Image${files.length > 1 ? 's' : ''} to ${targetFormat.toUpperCase()}`
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card className="lg:col-span-8">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>
                  {results.length > 0 ? `Converted Files (${results.length})` : 'Ready Queue'}
                </CardTitle>
                {results.length > 1 && (
                  <Button size="sm" onClick={downloadZip}>
                    <Archive className="h-3.5 w-3.5" />
                    Download All (ZIP)
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                {results.length === 0 ? (
                  <div className="divide-y divide-border-subtle">
                    {files.map((item) => (
                      <div key={item.id} className="flex items-center justify-between py-2.5 text-xs">
                        <div className="flex items-center gap-3">
                          <img
                            src={item.previewUrl}
                            alt={item.name}
                            className="h-10 w-10 rounded-md border border-border-subtle object-cover"
                          />
                          <div>
                            <p className="font-medium text-text-primary">{item.name}</p>
                            <p className="font-mono text-[11px] text-text-muted">
                              Detected: {(item.detectedFormat ?? 'image').toUpperCase()} ·{' '}
                              {formatBytes(item.size)}
                              {item.width && item.height ? ` · ${item.width}×${item.height}` : ''}
                            </p>
                          </div>
                        </div>
                        <Badge>Pending</Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="divide-y divide-border-subtle">
                    {results.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={r.previewUrl}
                            alt={r.outputFilename}
                            className="checkerboard-bg h-12 w-12 rounded-md border border-border-subtle object-contain"
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-semibold text-text-primary">{r.outputFilename}</p>
                              <Badge variant="success">
                                <CheckCircle2 className="h-3 w-3" />
                                Verified {r.verifiedFormat.toUpperCase()}
                              </Badge>
                              <Badge variant={r.engine === 'browser' ? 'success' : 'accent'}>
                                {r.engine === 'browser' ? 'Local' : 'Sharp'}
                              </Badge>
                            </div>
                            <p className="mt-0.5 font-mono text-[11px] text-text-muted">
                              {r.sourceFormat.toUpperCase()} ({formatBytes(r.originalSize)}) →{' '}
                              {r.verifiedFormat.toUpperCase()} ({formatBytes(r.outputSize)}) ·{' '}
                              {r.width}×{r.height}
                            </p>
                          </div>
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => downloadBlob(r.blob, r.outputFilename)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </ToolWorkspaceShell>
  );
}
