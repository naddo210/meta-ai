import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  CheckCircle2,
  Download,
  FolderArchive,
  Loader2,
  Play,
  Trash2,
  XCircle,
} from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button, cn } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Slider } from '@/components/ui/Controls';
import { usePageSeo } from '@/hooks/usePageSeo';
import { postFormDataForBlob, postFormDataForJson } from '@/services/apiClient';
import { canBrowserEncodeMime, runImageWorker } from '@/services/browserImageEngine';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { QueueStatus } from '@/types';
import { base64ToBlob, downloadBlob, formatBytes, sanitizeBaseFilename } from '@/utils/format';

type BulkOp = 'compress' | 'convert' | 'resize' | 'clean_metadata' | 'edit_metadata';

interface BulkItemState {
  id: string;
  selected: boolean;
  file: File;
  previewUrl: string;
  name: string;
  inputFormat: string;
  outputFormat: string;
  originalSize: number;
  outputSize: number | null;
  status: QueueStatus;
  percentSaved: number | null;
  error: string | null;
  outputBlob?: Blob;
  outputFilename?: string;
}

export function BulkProcessorPage() {
  usePageSeo({
    title: 'Bulk Image Processor — Batch Compress, Convert, Resize & Clean',
    description:
      'Process multiple images or folders simultaneously with controlled concurrency. Batch compress, convert formats, resize, clean metadata, and export as ZIP.',
    path: '/bulk-image-processor',
  });

  const { files, addFiles, removeFile, clearWorkspace, recordOperation } = useWorkspaceStore();
  const [queue, setQueue] = useState<BulkItemState[]>([]);

  const [operation, setOperation] = useState<BulkOp>('compress');
  const [compressMode, setCompressMode] = useState<'smart' | 'target_size' | 'quality' | 'lossless'>(
    'smart',
  );
  const [targetKb, setTargetKb] = useState(50);
  const [quality, setQuality] = useState(80);
  const [targetFormat, setTargetFormat] = useState<'webp' | 'avif' | 'jpeg' | 'png'>('webp');
  const [resizeWidth, setResizeWidth] = useState(1280);
  const [filenameSuffix, setFilenameSuffix] = useState('');

  // Bulk metadata edit fields (blank = keep existing per image)
  const [metaTitle, setMetaTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [metaKeywords, setMetaKeywords] = useState('');
  const [metaDocumentName, setMetaDocumentName] = useState('');
  const [metaUserComment, setMetaUserComment] = useState('');
  const [metaArtist, setMetaArtist] = useState('');
  const [metaCopyright, setMetaCopyright] = useState('');
  const [metaCreator, setMetaCreator] = useState('');
  const [metaUsageTerms, setMetaUsageTerms] = useState('');
  const [metaCreatorTool, setMetaCreatorTool] = useState('');
  const [metaRating, setMetaRating] = useState<string>('');
  const [metaLabel, setMetaLabel] = useState('');

  const [processing, setProcessing] = useState(false);
  const cancelFlagRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setQueue((prev) => {
      const prevMap = new Map(prev.map((p) => [p.id, p]));
      return files.map((f) => {
        const existing = prevMap.get(f.id);
        if (existing) return existing;
        return {
          id: f.id,
          selected: true,
          file: f.file,
          previewUrl: f.previewUrl,
          name: f.name,
          inputFormat: f.detectedFormat ?? 'image',
          outputFormat:
            operation === 'clean_metadata' || operation === 'edit_metadata'
              ? (f.detectedFormat ?? 'image')
              : targetFormat,
          originalSize: f.size,
          outputSize: null,
          status: 'waiting',
          percentSaved: null,
          error: null,
        };
      });
    });
  }, [files, operation, targetFormat]);

  const applySettingsToAll = () => {
    setQueue((prev) =>
      prev.map((it) => ({
        ...it,
        outputFormat:
          operation === 'clean_metadata' || operation === 'edit_metadata'
            ? it.inputFormat
            : targetFormat,
        status: 'waiting',
        error: null,
      })),
    );
  };

  const processOneItem = async (
    item: BulkItemState,
    signal: AbortSignal,
  ): Promise<{ blob: Blob; filename: string; outFmt: string }> => {
    const base = sanitizeBaseFilename(item.name);
    const suffix = filenameSuffix.trim() ? `-${filenameSuffix.trim().replace(/[^a-zA-Z0-9_-]/g, '')}` : '';

    if (operation === 'clean_metadata') {
      const form = new FormData();
      form.append('file', item.file);
      form.append('removeAll', 'true');
      const res = await postFormDataForJson<{
        filename: string;
        mimeType: string;
        format: string;
        imageBase64: string;
      }>('/api/metadata/clean', form, signal);
      return {
        blob: base64ToBlob(res.imageBase64, res.mimeType),
        filename: `${base}${suffix}.${res.format === 'jpeg' ? 'jpg' : res.format}`,
        outFmt: res.format,
      };
    }

    if (operation === 'edit_metadata') {
      const metadataPayload: Record<string, any> = {};
      const content: Record<string, any> = {};
      const authorCopyright: Record<string, any> = {};
      const xmpPanel: Record<string, any> = {};

      if (metaDescription.trim()) content.description = metaDescription.trim();
      if (metaTitle.trim()) content.title = metaTitle.trim();
      if (metaKeywords.trim()) {
        content.keywords = metaKeywords
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
      if (metaDocumentName.trim()) content.documentName = metaDocumentName.trim();
      if (metaUserComment.trim()) content.userComment = metaUserComment.trim();

      if (metaArtist.trim()) authorCopyright.artist = metaArtist.trim();
      if (metaCopyright.trim()) authorCopyright.copyright = metaCopyright.trim();
      if (metaCreator.trim()) authorCopyright.creator = metaCreator.trim();
      if (metaUsageTerms.trim()) authorCopyright.usageTerms = metaUsageTerms.trim();

      if (metaCreatorTool.trim()) xmpPanel.creatorTool = metaCreatorTool.trim();
      if (metaRating !== '') xmpPanel.rating = Number(metaRating);
      if (metaLabel.trim()) xmpPanel.label = metaLabel.trim();

      if (Object.keys(content).length) metadataPayload.content = content;
      if (Object.keys(authorCopyright).length) metadataPayload.authorCopyright = authorCopyright;
      if (Object.keys(xmpPanel).length) metadataPayload.xmpPanel = xmpPanel;

      if (Object.keys(metadataPayload).length === 0) {
        throw new Error('Fill in at least one metadata field to apply in bulk.');
      }

      const form = new FormData();
      form.append('file', item.file);
      form.append('metadata', JSON.stringify(metadataPayload));
      const res = await postFormDataForJson<{
        filename: string;
        mimeType: string;
        format: string;
        imageBase64: string;
      }>('/api/metadata/edit', form, signal);
      return {
        blob: base64ToBlob(res.imageBase64, res.mimeType),
        filename: `${base}${suffix}.${res.format === 'jpeg' ? 'jpg' : res.format}`,
        outFmt: res.format,
      };
    }

    const mimeForTarget =
      targetFormat === 'jpeg'
        ? 'image/jpeg'
        : targetFormat === 'png'
          ? 'image/png'
          : targetFormat === 'webp'
            ? 'image/webp'
            : null;
    const browserSupports = mimeForTarget ? await canBrowserEncodeMime(mimeForTarget) : false;

    if (operation === 'convert') {
      if (browserSupports && mimeForTarget && item.inputFormat !== 'tiff' && item.inputFormat !== 'avif') {
        const res = await runImageWorker<{ blob: Blob }>({
          type: 'convert',
          file: item.file,
          targetMime: mimeForTarget,
          quality,
          flattenTransparency: targetFormat === 'jpeg',
          backgroundColor: '#ffffff',
        });
        const ext = targetFormat === 'jpeg' ? 'jpg' : targetFormat;
        return { blob: res.blob, filename: `${base}${suffix}.${ext}`, outFmt: targetFormat };
      }
      const form = new FormData();
      form.append('file', item.file);
      form.append('targetFormat', targetFormat);
      form.append('quality', String(quality));
      const { blob } = await postFormDataForBlob('/api/convert', form, signal);
      const ext = targetFormat === 'jpeg' ? 'jpg' : targetFormat;
      return { blob, filename: `${base}${suffix}.${ext}`, outFmt: targetFormat };
    }

    if (operation === 'resize') {
      if (browserSupports && mimeForTarget && item.inputFormat !== 'tiff') {
        const res = await runImageWorker<{ blob: Blob }>({
          type: 'resize',
          file: item.file,
          width: resizeWidth,
          fit: 'inside',
          position: 'center',
          backgroundColor: '#ffffff',
          withoutEnlargement: true,
          targetMime: mimeForTarget,
          quality,
        });
        const ext = targetFormat === 'jpeg' ? 'jpg' : targetFormat;
        return { blob: res.blob, filename: `${base}${suffix}.${ext}`, outFmt: targetFormat };
      }
      const form = new FormData();
      form.append('file', item.file);
      form.append('width', String(resizeWidth));
      form.append('outputFormat', targetFormat);
      form.append('quality', String(quality));
      const { blob } = await postFormDataForBlob('/api/resize', form, signal);
      const ext = targetFormat === 'jpeg' ? 'jpg' : targetFormat;
      return { blob, filename: `${base}${suffix}.${ext}`, outFmt: targetFormat };
    }

    // COMPRESS
    const form = new FormData();
    form.append('file', item.file);
    form.append('mode', compressMode);
    if (compressMode === 'target_size') form.append('targetBytes', String(targetKb * 1024));
    if (compressMode === 'quality') form.append('quality', String(quality));
    form.append('outputFormat', targetFormat);
    form.append('allowResize', 'true');
    const { blob, meta } = await postFormDataForBlob<{ format?: string }>(
      '/api/compress',
      form,
      signal,
    );
    const fmt = meta?.format ?? targetFormat;
    const ext = fmt === 'jpeg' ? 'jpg' : fmt;
    return { blob, filename: `${base}${suffix}.${ext}`, outFmt: fmt };
  };

  const handleProcessAll = async () => {
    const targets = queue.filter((q) => q.selected);
    if (targets.length === 0) return;

    setProcessing(true);
    cancelFlagRef.current = false;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Controlled concurrency = 2 to protect browser memory
    const CONCURRENCY = 2;
    let cursor = 0;

    const runWorker = async () => {
      while (cursor < targets.length && !cancelFlagRef.current) {
        const current = targets[cursor];
        cursor += 1;

        setQueue((prev) =>
          prev.map((it) => (it.id === current.id ? { ...it, status: 'processing', error: null } : it)),
        );

        try {
          const out = await processOneItem(current, controller.signal);
          const saved = current.originalSize - out.blob.size;
          const pct = Number(((saved / current.originalSize) * 100).toFixed(1));

          setQueue((prev) =>
            prev.map((it) =>
              it.id === current.id
                ? {
                    ...it,
                    status: 'completed',
                    outputSize: out.blob.size,
                    percentSaved: pct,
                    outputFormat: out.outFmt,
                    outputBlob: out.blob,
                    outputFilename: out.filename,
                  }
                : it,
            ),
          );

          recordOperation({
            tool: 'Bulk Processor',
            filename: out.filename,
            originalSize: current.originalSize,
            outputSize: out.blob.size,
            percentSaved: pct,
            engine:
              operation === 'compress' ||
              operation === 'clean_metadata' ||
              operation === 'edit_metadata'
                ? 'server'
                : 'browser',
          });
        } catch (err) {
          const cancelled = err instanceof DOMException && err.name === 'AbortError';
          setQueue((prev) =>
            prev.map((it) =>
              it.id === current.id
                ? {
                    ...it,
                    status: cancelled ? 'cancelled' : 'failed',
                    error: cancelled
                      ? 'Cancelled'
                      : err instanceof Error
                        ? err.message
                        : 'Processing error',
                  }
                : it,
            ),
          );
        }
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, () => runWorker()));

    if (cancelFlagRef.current) {
      setQueue((prev) =>
        prev.map((it) => (it.status === 'waiting' ? { ...it, status: 'cancelled' } : it)),
      );
    }

    setProcessing(false);
    abortControllerRef.current = null;
  };

  const handleCancel = () => {
    cancelFlagRef.current = true;
    abortControllerRef.current?.abort();
  };

  const completedItems = queue.filter((q) => q.status === 'completed' && q.outputBlob);

  const downloadZip = async () => {
    if (completedItems.length === 0) return;
    const zip = new JSZip();
    const used = new Set<string>();
    for (const item of completedItems) {
      let name = item.outputFilename ?? item.name;
      if (used.has(name)) {
        const dot = name.lastIndexOf('.');
        name = `${name.slice(0, dot)}-${item.id.slice(-4)}${name.slice(dot)}`;
      }
      used.add(name);
      zip.file(name, item.outputBlob!);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `pixelforge-bulk-${operation}.zip`);
  };

  const allSelected = queue.length > 0 && queue.every((q) => q.selected);

  return (
    <ToolWorkspaceShell
      title="Bulk Image Processor"
      description="Queue multiple files or folders for batch compression, conversion, resizing, or metadata cleaning with controlled concurrency and ZIP packaging."
      executionMode="Hybrid · Auto"
      privacyNote="Bulk jobs process 2 files concurrently so browser memory stays predictable. You can cancel an in-flight batch at any moment."
    >
      <div className="space-y-6">
        <DropZone
          multiple
          allowFolder
          compact={queue.length > 0}
          onFilesAccepted={async (accepted) => {
            await addFiles(accepted);
          }}
          title="Drop multiple images or an entire folder"
          subtitle="Queue assets for bulk compression, conversion, resizing, or privacy cleaning."
        />

        {queue.length > 0 && (
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-4">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FolderArchive className="h-4 w-4 text-accent" />
                  Batch Settings
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="font-medium text-text-secondary">Batch Operation</label>
                  <select
                    value={operation}
                    onChange={(e) => setOperation(e.target.value as BulkOp)}
                    className="h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-3 text-sm"
                  >
                    <option value="compress">Bulk Compression</option>
                    <option value="edit_metadata">Bulk Metadata Edit</option>
                    <option value="convert">Bulk Format Conversion</option>
                    <option value="resize">Bulk Resize</option>
                    <option value="clean_metadata">Bulk Metadata Cleaning</option>
                  </select>
                </div>

                {operation === 'compress' && (
                  <div className="space-y-3 rounded-lg border border-border-subtle bg-bg-secondary/50 p-3">
                    <label className="block space-y-1">
                      <span className="font-medium">Mode</span>
                      <select
                        value={compressMode}
                        onChange={(e) => setCompressMode(e.target.value as typeof compressMode)}
                        className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2 text-xs"
                      >
                        <option value="smart">Smart Auto</option>
                        <option value="target_size">Target Size (KB)</option>
                        <option value="quality">Quality Percentage</option>
                        <option value="lossless">Lossless</option>
                      </select>
                    </label>
                    {compressMode === 'target_size' && (
                      <label className="block space-y-1">
                        <span className="font-medium">Target Size (KB)</span>
                        <input
                          type="number"
                          min={5}
                          value={targetKb}
                          onChange={(e) => setTargetKb(Number(e.target.value))}
                          className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2 font-mono"
                        />
                      </label>
                    )}
                    {compressMode === 'quality' && (
                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <span>Quality</span>
                          <span className="font-mono text-accent">{quality}%</span>
                        </div>
                        <Slider value={quality} min={10} max={100} onValueChange={setQuality} />
                      </div>
                    )}
                  </div>
                )}

                {operation === 'resize' && (
                  <label className="block space-y-1">
                    <span className="font-medium text-text-secondary">Max Width (px)</span>
                    <input
                      type="number"
                      min={16}
                      max={8000}
                      value={resizeWidth}
                      onChange={(e) => setResizeWidth(Number(e.target.value))}
                      className="h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-3 font-mono text-sm"
                    />
                  </label>
                )}

                {operation === 'edit_metadata' && (
                  <div className="space-y-2.5 rounded-lg border border-border-subtle bg-bg-secondary/50 p-3">
                    <p className="text-[11px] text-text-muted">
                      Leave any field blank to preserve each image&apos;s existing value.
                    </p>
                    <input
                      value={metaTitle}
                      onChange={(e) => setMetaTitle(e.target.value)}
                      placeholder="Title (XMP Title / IPTC ObjectName)"
                      className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2.5"
                    />
                    <textarea
                      rows={2}
                      value={metaDescription}
                      onChange={(e) => setMetaDescription(e.target.value)}
                      placeholder="Description (XMP Description / IPTC Caption)"
                      className="w-full rounded border border-border-subtle bg-bg-primary p-2"
                    />
                    <input
                      value={metaKeywords}
                      onChange={(e) => setMetaKeywords(e.target.value)}
                      placeholder="Keywords (comma separated)"
                      className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2.5"
                    />
                    <input
                      value={metaDocumentName}
                      onChange={(e) => setMetaDocumentName(e.target.value)}
                      placeholder="Document Name"
                      className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2.5"
                    />
                    <input
                      value={metaUserComment}
                      onChange={(e) => setMetaUserComment(e.target.value)}
                      placeholder="User Comment"
                      className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2.5"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={metaArtist}
                        onChange={(e) => setMetaArtist(e.target.value)}
                        placeholder="Artist"
                        className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2.5"
                      />
                      <input
                        value={metaCreator}
                        onChange={(e) => setMetaCreator(e.target.value)}
                        placeholder="Creator"
                        className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2.5"
                      />
                    </div>
                    <input
                      value={metaCopyright}
                      onChange={(e) => setMetaCopyright(e.target.value)}
                      placeholder="Copyright notice"
                      className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2.5"
                    />
                    <input
                      value={metaUsageTerms}
                      onChange={(e) => setMetaUsageTerms(e.target.value)}
                      placeholder="Usage Terms"
                      className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2.5"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        value={metaCreatorTool}
                        onChange={(e) => setMetaCreatorTool(e.target.value)}
                        placeholder="Creator Tool"
                        className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2"
                      />
                      <select
                        value={metaRating}
                        onChange={(e) => setMetaRating(e.target.value)}
                        className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2"
                      >
                        <option value="">Rating (keep)</option>
                        <option value="0">0 (Unrated)</option>
                        <option value="1">1 Star</option>
                        <option value="2">2 Stars</option>
                        <option value="3">3 Stars</option>
                        <option value="4">4 Stars</option>
                        <option value="5">5 Stars</option>
                      </select>
                      <input
                        value={metaLabel}
                        onChange={(e) => setMetaLabel(e.target.value)}
                        placeholder="Label"
                        className="h-8 w-full rounded border border-border-subtle bg-bg-primary px-2"
                      />
                    </div>
                  </div>
                )}

                {operation !== 'clean_metadata' && operation !== 'edit_metadata' && (
                  <label className="block space-y-1">
                    <span className="font-medium text-text-secondary">Output Format</span>
                    <select
                      value={targetFormat}
                      onChange={(e) => setTargetFormat(e.target.value as typeof targetFormat)}
                      className="h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-3 text-sm"
                    >
                      <option value="webp">WebP</option>
                      <option value="avif">AVIF</option>
                      <option value="jpeg">JPEG</option>
                      <option value="png">PNG</option>
                    </select>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="font-medium text-text-secondary">Filename Suffix (optional)</span>
                  <input
                    value={filenameSuffix}
                    onChange={(e) => setFilenameSuffix(e.target.value)}
                    placeholder="e.g. opt"
                    className="h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-3 font-mono text-xs"
                  />
                </label>

                <div className="flex flex-col gap-2 pt-2">
                  <Button variant="outline" size="sm" onClick={applySettingsToAll} disabled={processing}>
                    Apply Settings to All
                  </Button>
                  {!processing ? (
                    <Button onClick={handleProcessAll}>
                      <Play className="h-4 w-4" />
                      Process Selected ({queue.filter((q) => q.selected).length})
                    </Button>
                  ) : (
                    <Button variant="destructive" onClick={handleCancel}>
                      Cancel Processing
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-8">
              <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CardTitle>Queue ({queue.length})</CardTitle>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setQueue((prev) => prev.map((it) => ({ ...it, selected: !allSelected })))
                    }
                  >
                    {allSelected ? 'Deselect All' : 'Select All'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      for (const item of queue.filter((q) => q.selected)) removeFile(item.id);
                    }}
                    disabled={processing}
                  >
                    Remove Selected
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={clearWorkspace}
                    disabled={processing}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear All
                  </Button>
                </div>

                {completedItems.length > 0 && (
                  <Button size="sm" onClick={downloadZip}>
                    <Archive className="h-3.5 w-3.5" />
                    Download ZIP ({completedItems.length})
                  </Button>
                )}
              </CardHeader>

              <CardContent>
                <div className="divide-y divide-border-subtle">
                  {queue.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={() =>
                            setQueue((prev) =>
                              prev.map((q) =>
                                q.id === item.id ? { ...q, selected: !q.selected } : q,
                              ),
                            )
                          }
                          className="accent-accent"
                        />
                        <img
                          src={item.previewUrl}
                          alt={item.name}
                          className="h-10 w-10 shrink-0 rounded border border-border-subtle object-cover"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-text-primary">{item.name}</p>
                          <p className="font-mono text-[11px] text-text-muted">
                            {item.inputFormat.toUpperCase()} ({formatBytes(item.originalSize)}) →{' '}
                            {item.outputFormat.toUpperCase()}
                            {item.outputSize !== null ? ` (${formatBytes(item.outputSize)})` : ''}
                          </p>
                          {item.error && (
                            <p className="mt-0.5 text-[11px] text-red-600">{item.error}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {item.percentSaved !== null && (
                          <Badge variant={item.percentSaved >= 0 ? 'success' : 'warning'}>
                            {item.percentSaved >= 0 ? `-${item.percentSaved}%` : `+${Math.abs(item.percentSaved)}%`}
                          </Badge>
                        )}
                        <Badge
                          variant={
                            item.status === 'completed'
                              ? 'success'
                              : item.status === 'failed'
                                ? 'danger'
                                : item.status === 'processing'
                                  ? 'accent'
                                  : 'neutral'
                          }
                          className={cn('capitalize')}
                        >
                          {item.status === 'processing' && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          {item.status === 'completed' && <CheckCircle2 className="h-3 w-3" />}
                          {item.status === 'failed' && <XCircle className="h-3 w-3" />}
                          {item.status}
                        </Badge>
                        {item.outputBlob && item.outputFilename && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => downloadBlob(item.outputBlob!, item.outputFilename!)}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </ToolWorkspaceShell>
  );
}
