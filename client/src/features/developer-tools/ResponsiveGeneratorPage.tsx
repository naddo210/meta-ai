import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import { Archive, Check, Copy, LayoutGrid, Loader2, Plus } from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Slider } from '@/components/ui/Controls';
import { usePageSeo } from '@/hooks/usePageSeo';
import { postFormDataForBlob } from '@/services/apiClient';
import { canBrowserEncodeMime, runImageWorker } from '@/services/browserImageEngine';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { copyText, downloadBlob, formatBytes, sanitizeBaseFilename } from '@/utils/format';

const DEFAULT_WIDTHS = [320, 480, 640, 768, 1024, 1280, 1440, 1920];

interface VariantAsset {
  width: number;
  format: 'avif' | 'webp' | 'jpeg';
  filename: string;
  size: number;
  blob: Blob;
}

export function ResponsiveGeneratorPage() {
  usePageSeo({
    title: 'Responsive Image Generator — <picture>, srcset & AVIF/WebP/JPG',
    description:
      'Generate responsive image breakpoints across AVIF, WebP, and JPEG fallbacks with production <picture>, srcset, sizes, and lazy-loading snippets.',
    path: '/responsive-image-generator',
  });

  const { files, activeFileId, addFiles, setActiveFile, recordOperation } = useWorkspaceStore();
  const activeFile = files.find((f) => f.id === activeFileId) ?? files[0] ?? null;

  const [selectedWidths, setSelectedWidths] = useState<number[]>([320, 640, 1024, 1280, 1920]);
  const [customWidthInput, setCustomWidthInput] = useState('');
  const [formats, setFormats] = useState<{ avif: boolean; webp: boolean; jpeg: boolean }>({
    avif: true,
    webp: true,
    jpeg: true,
  });
  const [quality, setQuality] = useState(80);
  const [altText, setAltText] = useState('Responsive web image');
  const [sizesAttr, setSizesAttr] = useState('(max-width: 768px) 100vw, 1280px');
  const [basePath, setBasePath] = useState('/images/');

  const [generating, setGenerating] = useState(false);
  const [variants, setVariants] = useState<VariantAsset[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setVariants([]);
  }, [activeFile?.id]);

  const addCustomWidth = () => {
    const val = Number.parseInt(customWidthInput, 10);
    if (!Number.isFinite(val) || val < 64 || val > 6000) return;
    if (!selectedWidths.includes(val)) {
      setSelectedWidths((prev) => [...prev, val].sort((a, b) => a - b));
    }
    setCustomWidthInput('');
  };

  const generateSet = async () => {
    if (!activeFile) return;
    const activeFormats = (['avif', 'webp', 'jpeg'] as const).filter((f) => formats[f]);
    if (selectedWidths.length === 0 || activeFormats.length === 0) {
      setError('Select at least one width and one format.');
      return;
    }

    setGenerating(true);
    setError(null);
    const out: VariantAsset[] = [];

    try {
      const base = sanitizeBaseFilename(activeFile.name);
      const sortedWidths = [...selectedWidths].sort((a, b) => a - b);
      const canWebp = await canBrowserEncodeMime('image/webp');
      const canJpg = await canBrowserEncodeMime('image/jpeg');

      for (const w of sortedWidths) {
        for (const fmt of activeFormats) {
          const ext = fmt === 'jpeg' ? 'jpg' : fmt;
          const filename = `${base}-${w}.${ext}`;
          let blob: Blob;

          const canBrowserDo =
            (fmt === 'webp' && canWebp) || (fmt === 'jpeg' && canJpg);

          if (canBrowserDo && activeFile.detectedFormat !== 'tiff') {
            const res = await runImageWorker<{ blob: Blob }>({
              type: 'resize',
              file: activeFile.file,
              width: w,
              fit: 'inside',
              position: 'center',
              backgroundColor: '#ffffff',
              withoutEnlargement: true,
              targetMime: fmt === 'jpeg' ? 'image/jpeg' : 'image/webp',
              quality,
            });
            blob = res.blob;
          } else {
            const form = new FormData();
            form.append('file', activeFile.file);
            form.append('width', String(w));
            form.append('fit', 'inside');
            form.append('withoutEnlargement', 'true');
            form.append('outputFormat', fmt);
            form.append('quality', String(fmt === 'avif' ? Math.max(45, quality - 14) : quality));
            const res = await postFormDataForBlob('/api/resize', form);
            blob = res.blob;
          }

          out.push({ width: w, format: fmt, filename, size: blob.size, blob });
        }
      }

      setVariants(out);
      recordOperation({
        tool: 'Responsive Generator',
        filename: `${base}-responsive.zip`,
        originalSize: activeFile.size,
        outputSize: out.reduce((s, v) => s + v.size, 0),
        percentSaved: 0,
        engine: activeFormats.includes('avif') ? 'server' : 'browser',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate responsive variants.');
    } finally {
      setGenerating(false);
    }
  };

  const buildSrcset = (fmt: 'avif' | 'webp' | 'jpeg') =>
    variants
      .filter((v) => v.format === fmt)
      .map((v) => `${basePath}${v.filename} ${v.width}w`)
      .join(', ');

  const fallbackImg =
    variants.filter((v) => v.format === 'jpeg').slice(-1)[0] ??
    variants.slice(-1)[0];

  const pictureSnippet = variants.length
    ? `<picture>\n${
        formats.avif
          ? `  <source\n    type="image/avif"\n    srcset="${buildSrcset('avif')}"\n    sizes="${sizesAttr}"\n  />\n`
          : ''
      }${
        formats.webp
          ? `  <source\n    type="image/webp"\n    srcset="${buildSrcset('webp')}"\n    sizes="${sizesAttr}"\n  />\n`
          : ''
      }  <img\n    src="${basePath}${fallbackImg?.filename ?? 'image.jpg'}"\n    alt="${altText}"\n    loading="lazy"\n    decoding="async"\n    width="${fallbackImg?.width ?? activeFile?.width ?? 1280}"\n  />\n</picture>`
    : '';

  const imgSrcsetSnippet = variants.length
    ? `<img\n  src="${basePath}${fallbackImg?.filename ?? 'image.jpg'}"\n  srcset="${buildSrcset(formats.webp ? 'webp' : formats.jpeg ? 'jpeg' : 'avif')}"\n  sizes="${sizesAttr}"\n  alt="${altText}"\n  loading="lazy"\n  decoding="async"\n/>`
    : '';

  const downloadPackage = async () => {
    const zip = new JSZip();
    for (const v of variants) zip.file(v.filename, v.blob);
    zip.file('picture-snippet.html', pictureSnippet);
    zip.file('img-srcset-snippet.html', imgSrcsetSnippet);
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${sanitizeBaseFilename(activeFile?.name ?? 'responsive')}-bundle.zip`);
  };

  return (
    <ToolWorkspaceShell
      title="Responsive Image Generator"
      description="Generate multi-width AVIF, WebP, and JPEG variants with ready-to-paste <picture>, srcset, sizes, and lazy-loading markup."
      executionMode="Hybrid · Auto"
      privacyNote="WebP and JPEG breakpoints render locally in your browser Web Worker. AVIF variants route through Sharp."
    >
      {!activeFile ? (
        <DropZone
          onFilesAccepted={async (accepted) => {
            const added = await addFiles(accepted);
            if (added[0]) setActiveFile(added[0].id);
          }}
          title="Drop a high-resolution image to build responsive breakpoints"
          subtitle="Generates 320px–1920px AVIF, WebP, and JPEG variants plus production HTML."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <LayoutGrid className="h-4 w-4 text-accent" />
                Breakpoint Matrix
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="space-y-2">
                <p className="font-medium text-text-secondary">Widths (px)</p>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(new Set([...DEFAULT_WIDTHS, ...selectedWidths]))
                    .sort((a, b) => a - b)
                    .map((w) => {
                      const active = selectedWidths.includes(w);
                      return (
                        <button
                          key={w}
                          type="button"
                          onClick={() =>
                            setSelectedWidths((prev) =>
                              prev.includes(w)
                                ? prev.filter((x) => x !== w)
                                : [...prev, w].sort((a, b) => a - b),
                            )
                          }
                          className={`rounded-md border px-2.5 py-1 font-mono ${
                            active
                              ? 'border-accent bg-accent text-white'
                              : 'border-border-subtle bg-bg-secondary text-text-secondary'
                          }`}
                        >
                          {w}w
                        </button>
                      );
                    })}
                </div>
                <div className="flex gap-2 pt-1">
                  <input
                    type="number"
                    placeholder="Custom width (px)"
                    value={customWidthInput}
                    onChange={(e) => setCustomWidthInput(e.target.value)}
                    className="h-8 flex-1 rounded-lg border border-border-subtle bg-bg-primary px-2.5 font-mono"
                  />
                  <Button size="sm" variant="outline" onClick={addCustomWidth}>
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="font-medium text-text-secondary">Output Formats</p>
                <div className="flex gap-2">
                  {(['avif', 'webp', 'jpeg'] as const).map((fmt) => (
                    <label
                      key={fmt}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-secondary px-3 py-1.5 font-mono uppercase"
                    >
                      <input
                        type="checkbox"
                        checked={formats[fmt]}
                        onChange={() => setFormats((prev) => ({ ...prev, [fmt]: !prev[fmt] }))}
                        className="accent-accent"
                      />
                      {fmt === 'jpeg' ? 'JPG' : fmt}
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="font-medium text-text-secondary">Quality</span>
                  <span className="font-mono text-accent">{quality}%</span>
                </div>
                <Slider value={quality} min={30} max={95} onValueChange={setQuality} />
              </div>

              <label className="block space-y-1">
                <span className="font-medium text-text-secondary">HTML alt text</span>
                <input
                  value={altText}
                  onChange={(e) => setAltText(e.target.value)}
                  className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="font-medium text-text-secondary">sizes attribute</span>
                  <input
                    value={sizesAttr}
                    onChange={(e) => setSizesAttr(e.target.value)}
                    className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 font-mono text-[11px]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-text-secondary">Asset path prefix</span>
                  <input
                    value={basePath}
                    onChange={(e) => setBasePath(e.target.value)}
                    className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 font-mono text-[11px]"
                  />
                </label>
              </div>

              {error && <p className="text-red-600">{error}</p>}

              <Button className="w-full" onClick={generateSet} disabled={generating}>
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating {selectedWidths.length * Object.values(formats).filter(Boolean).length}{' '}
                    variants…
                  </>
                ) : (
                  'Generate Responsive Set'
                )}
              </Button>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Generated Markup &amp; Assets</CardTitle>
              {variants.length > 0 && (
                <Button size="sm" onClick={downloadPackage}>
                  <Archive className="h-3.5 w-3.5" />
                  Download Asset Package (ZIP)
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {variants.length === 0 ? (
                <p className="py-8 text-center text-xs text-text-muted">
                  Configure widths and formats, then generate real breakpoint variants and code
                  snippets.
                </p>
              ) : (
                <>
                  {[
                    { key: 'picture', title: 'A. HTML <picture> Element (with lazy loading)', code: pictureSnippet },
                    { key: 'srcset', title: 'B. Standard <img> + srcset + sizes', code: imgSrcsetSnippet },
                  ].map((block) => (
                    <div
                      key={block.key}
                      className="overflow-hidden rounded-lg border border-border-subtle bg-bg-secondary/40"
                    >
                      <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2 text-xs">
                        <span className="font-semibold text-text-primary">{block.title}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            if (await copyText(block.code)) {
                              setCopiedKey(block.key);
                              setTimeout(() => setCopiedKey(null), 1300);
                            }
                          }}
                        >
                          {copiedKey === block.key ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copy
                        </Button>
                      </div>
                      <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-text-secondary">
                        {block.code}
                      </pre>
                    </div>
                  ))}

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-text-primary">
                      Generated Asset Files ({variants.length})
                    </p>
                    <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
                      {variants.map((v) => (
                        <div
                          key={v.filename}
                          className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-mono text-[11px] font-medium">
                              {v.filename}
                            </p>
                            <p className="text-[11px] text-text-muted">
                              {v.width}w · {formatBytes(v.size)}
                            </p>
                          </div>
                          <Badge>{v.format.toUpperCase()}</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </ToolWorkspaceShell>
  );
}
