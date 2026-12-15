import { useEffect, useState } from 'react';
import { optimize } from 'svgo/browser';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Slider, Switch } from '@/components/ui/Controls';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { copyText, downloadBlob, formatBytes, sanitizeBaseFilename } from '@/utils/format';

function sanitizeSvgMarkupForPreview(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, '');
}

const SAMPLE_SVG = `<!-- Generated icon -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <metadata>Created by Vector Tool</metadata>
  <g id="layer-1">
    <rect x="8.0000" y="8.0000" width="48.0000" height="48.0000" rx="10" fill="#2563EB" />
    <path d="M 20.000 32.000 L 28.000 40.000 L 44.000 24.000" stroke="#FFFFFF" stroke-width="4.0" fill="none" stroke-linecap="round" />
  </g>
</svg>`;

export function SvgOptimizerPage() {
  usePageSeo({
    title: 'SVG Optimizer — Minify & Clean Vector Graphics with SVGO',
    description:
      'Minify SVG files locally in your browser using SVGO. Remove comments, metadata, and whitespace while preserving viewBox and visual rendering.',
    path: '/svg-optimizer',
  });

  const { recordOperation } = useWorkspaceStore();
  const [sourceName, setSourceName] = useState('icon.svg');
  const [rawSvg, setRawSvg] = useState(SAMPLE_SVG);
  const [optimizedSvg, setOptimizedSvg] = useState('');

  const [removeComments, setRemoveComments] = useState(true);
  const [removeMetadata, setRemoveMetadata] = useState(true);
  const [cleanupIds, setCleanupIds] = useState(true);
  const [collapseGroups, setCollapseGroups] = useState(true);
  const [prettify, setPrettify] = useState(false);
  const [precision, setPrecision] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const runOptimize = (svgText: string) => {
    setError(null);
    const cleaned = sanitizeSvgMarkupForPreview(svgText).trim();
    if (!/<svg[\s>]/i.test(cleaned)) {
      setError('Input does not contain a valid <svg> root element.');
      setOptimizedSvg('');
      return;
    }

    try {
      const result = optimize(cleaned, {
        multipass: true,
        js2svg: prettify ? { indent: 2, pretty: true } : { pretty: false },
        plugins: [
          {
            name: 'preset-default',
            params: {
              floatPrecision: precision,
              overrides: {
                ...(removeComments ? {} : { removeComments: false }),
                ...(removeMetadata ? {} : { removeMetadata: false }),
                ...(cleanupIds ? {} : { cleanupIds: false }),
                ...(collapseGroups ? {} : { collapseGroups: false }),
              },
            },
          },
          'removeScripts',
        ],
      });
      setOptimizedSvg(result.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SVGO failed to parse SVG.');
    }
  };

  useEffect(() => {
    runOptimize(rawSvg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawSvg, removeComments, removeMetadata, cleanupIds, collapseGroups, prettify, precision]);

  const origBytes = new Blob([rawSvg]).size;
  const optBytes = new Blob([optimizedSvg]).size;
  const saved = origBytes - optBytes;
  const pct = origBytes > 0 ? ((saved / origBytes) * 100).toFixed(1) : '0.0';
  const hasViewBox = /\bviewBox\s*=\s*["'][^"']+["']/i.test(optimizedSvg);

  const handleDownload = () => {
    const outName = `${sanitizeBaseFilename(sourceName)}.min.svg`;
    const blob = new Blob([optimizedSvg], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, outName);
    recordOperation({
      tool: 'SVG Optimizer',
      filename: outName,
      originalSize: origBytes,
      outputSize: optBytes,
      percentSaved: Number(pct),
      engine: 'browser',
    });
  };

  return (
    <ToolWorkspaceShell
      title="SVG Optimizer"
      description="Minify and sanitize SVG markup locally using SVGO while preserving essential viewBox attributes and visual fidelity."
      executionMode="Local · Browser"
      privacyNote="Powered by SVGO running directly in your browser. Active scripts and inline event handlers are automatically stripped for safe previewing."
      showWorkspaceFiles={false}
    >
      <div className="space-y-6">
        <DropZone
          compact
          accept=".svg,image/svg+xml"
          supportedLabel="SVG"
          onFilesAccepted={async (accepted) => {
            const f = accepted[0];
            if (!f) return;
            setSourceName(f.name);
            setRawSvg(await f.text());
          }}
          title="Drop an SVG file or edit markup below"
          subtitle="Runs SVGO multipass optimization in real time."
        />

        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-accent" />
                SVGO Controls
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span>Remove comments</span>
                <Switch checked={removeComments} onCheckedChange={setRemoveComments} />
              </div>
              <div className="flex items-center justify-between">
                <span>Remove editor metadata</span>
                <Switch checked={removeMetadata} onCheckedChange={setRemoveMetadata} />
              </div>
              <div className="flex items-center justify-between">
                <span>Cleanup unused IDs</span>
                <Switch checked={cleanupIds} onCheckedChange={setCleanupIds} />
              </div>
              <div className="flex items-center justify-between">
                <span>Collapse redundant groups</span>
                <Switch checked={collapseGroups} onCheckedChange={setCollapseGroups} />
              </div>
              <div className="flex items-center justify-between">
                <span>Pretty-print output</span>
                <Switch checked={prettify} onCheckedChange={setPrettify} />
              </div>

              <div className="space-y-1 border-t border-border-subtle pt-3">
                <div className="flex justify-between">
                  <span>Path float precision</span>
                  <span className="font-mono text-accent">{precision}</span>
                </div>
                <Slider value={precision} min={1} max={5} onValueChange={setPrecision} />
              </div>

              {optimizedSvg && (
                <div className="space-y-2 rounded-lg border border-border-subtle bg-bg-secondary p-3">
                  <div className="flex justify-between">
                    <span className="text-text-muted">Original</span>
                    <span className="font-mono">{formatBytes(origBytes)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-muted">Optimized</span>
                    <span className="font-mono text-accent">{formatBytes(optBytes)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-muted">Savings</span>
                    <span className="font-mono text-emerald-600">{pct}%</span>
                  </div>
                  <div className="pt-1">
                    <Badge variant={hasViewBox ? 'success' : 'warning'}>
                      {hasViewBox ? 'viewBox preserved' : 'No viewBox in source'}
                    </Badge>
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <Button
                  className="flex-1"
                  onClick={handleDownload}
                  disabled={!optimizedSvg}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download SVG
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    if (await copyText(optimizedSvg)) {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1200);
                    }
                  }}
                  disabled={!optimizedSvg}
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4 lg:col-span-8">
            {error && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700">
                {error}
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Card>
                <CardHeader className="py-3">
                  <CardTitle className="text-xs">Before Preview</CardTitle>
                </CardHeader>
                <CardContent className="checkerboard-bg flex h-44 items-center justify-center p-4">
                  <img
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(
                      sanitizeSvgMarkupForPreview(rawSvg),
                    )}`}
                    alt="Original SVG preview"
                    className="max-h-36 max-w-full object-contain"
                  />
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="py-3">
                  <CardTitle className="text-xs">After Preview (Optimized)</CardTitle>
                </CardHeader>
                <CardContent className="checkerboard-bg flex h-44 items-center justify-center p-4">
                  {optimizedSvg && (
                    <img
                      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(optimizedSvg)}`}
                      alt="Optimized SVG preview"
                      className="max-h-36 max-w-full object-contain"
                    />
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-text-secondary">
                  Source SVG Markup
                </label>
                <textarea
                  rows={9}
                  value={rawSvg}
                  onChange={(e) => setRawSvg(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-primary p-3 font-mono text-[11px]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-text-secondary">
                  Optimized SVG Output
                </label>
                <textarea
                  rows={9}
                  readOnly
                  value={optimizedSvg}
                  className="w-full rounded-xl border border-border-subtle bg-bg-secondary p-3 font-mono text-[11px]"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </ToolWorkspaceShell>
  );
}
