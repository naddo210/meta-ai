import { useState } from 'react';
import { Archive, Check, Copy, Download, Loader2, Sparkles } from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { usePageSeo } from '@/hooks/usePageSeo';
import { postFormDataForJson } from '@/services/apiClient';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { base64ToBlob, copyText, downloadBlob, formatBytes } from '@/utils/format';

interface FaviconAsset {
  filename: string;
  width: number;
  height: number;
  mimeType: string;
  size: number;
  base64: string;
}

interface FaviconResponse {
  zipBase64: string;
  assets: FaviconAsset[];
  htmlSnippet: string;
  webManifest: string;
}

export function FaviconGeneratorPage() {
  usePageSeo({
    title: 'Favicon Generator — Multi-Size ICO, PNG & Web Manifest',
    description:
      'Generate favicon.ico, 16x16, 32x32, 48x48, 180x180 Apple touch icon, 192x192, 512x512 icons, site.webmanifest, and HTML tags from SVG, PNG, or JPG.',
    path: '/favicon-generator',
  });

  const { files, activeFileId, addFiles, setActiveFile, recordOperation } = useWorkspaceStore();
  const activeFile = files.find((f) => f.id === activeFileId) ?? files[0] ?? null;

  const [appName, setAppName] = useState('PixelForge App');
  const [themeColor, setThemeColor] = useState('#2563eb');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pkg, setPkg] = useState<FaviconResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleGenerate = async () => {
    if (!activeFile) return;
    setGenerating(true);
    setError(null);

    try {
      const form = new FormData();
      form.append('file', activeFile.file);
      form.append('appName', appName.trim() || 'PixelForge App');
      form.append('themeColor', themeColor);

      const res = await postFormDataForJson<FaviconResponse>('/api/favicon/generate', form);
      setPkg(res);
      recordOperation({
        tool: 'Favicon Generator',
        filename: 'pixelforge-favicons.zip',
        originalSize: activeFile.size,
        outputSize: res.assets.reduce((acc, a) => acc + a.size, 0),
        percentSaved: 0,
        engine: 'server',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Favicon generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <ToolWorkspaceShell
      title="Favicon Generator"
      description="Create a complete favicon.ico, Apple touch icon, Android Chrome icons, site.webmanifest, and HTML link snippet from SVG, PNG, or JPG."
      executionMode="Server · Sharp"
      privacyNote="High-density SVG rasterization and multi-frame favicon.ico packaging run ephemerally on Sharp without permanent storage."
    >
      {!activeFile ? (
        <DropZone
          accept="image/svg+xml,image/png,image/jpeg,image/webp,.svg,.png,.jpg,.jpeg,.webp"
          supportedLabel="SVG, PNG, JPG, WebP (Square 512×512+ or SVG recommended)"
          onFilesAccepted={async (accepted) => {
            const added = await addFiles(accepted);
            if (added[0]) setActiveFile(added[0].id);
          }}
          title="Drop your brand icon or SVG logo"
          subtitle="Generates favicon.ico (16/32/48), 180×180 Apple touch icon, 192×192, 512×512, and manifest."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-accent" />
                Package Configuration
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="checkerboard-bg flex h-36 items-center justify-center rounded-lg border border-border-subtle p-3">
                <img
                  src={activeFile.previewUrl}
                  alt={activeFile.name}
                  className="max-h-28 max-w-full object-contain"
                />
              </div>

              <label className="block space-y-1">
                <span className="font-medium text-text-secondary">App / Website Name</span>
                <input
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border-subtle bg-bg-primary px-3 text-sm"
                />
              </label>

              <div className="flex items-center justify-between rounded-lg bg-bg-secondary px-3 py-2">
                <span className="font-medium text-text-secondary">Theme Color</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={themeColor}
                    onChange={(e) => setThemeColor(e.target.value)}
                    className="h-6 w-8 cursor-pointer rounded border border-border-subtle"
                  />
                  <span className="font-mono">{themeColor}</span>
                </div>
              </div>

              {error && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-red-700">
                  {error}
                </p>
              )}

              <Button className="w-full" onClick={handleGenerate} disabled={generating}>
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating Icons…
                  </>
                ) : (
                  'Generate Favicon Package'
                )}
              </Button>
            </CardContent>
          </Card>

          <Card className="lg:col-span-8">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Generated Icons &amp; Snippets</CardTitle>
              {pkg && (
                <Button
                  size="sm"
                  onClick={() =>
                    downloadBlob(
                      base64ToBlob(pkg.zipBase64, 'application/zip'),
                      'pixelforge-favicons.zip',
                    )
                  }
                >
                  <Archive className="h-3.5 w-3.5" />
                  Download Favicon ZIP
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-5">
              {!pkg ? (
                <p className="py-10 text-center text-xs text-text-muted">
                  Click &ldquo;Generate Favicon Package&rdquo; to build all 7 icon formats,
                  manifest JSON, and HTML link tags.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {pkg.assets.map((asset) => (
                      <div
                        key={asset.filename}
                        className="flex flex-col justify-between rounded-xl border border-border-subtle bg-bg-secondary/40 p-3 text-xs"
                      >
                        <div className="checkerboard-bg flex h-20 items-center justify-center rounded-lg border border-border-subtle">
                          <img
                            src={`data:${asset.mimeType};base64,${asset.base64}`}
                            alt={asset.filename}
                            style={{
                              width: Math.min(48, Math.max(16, asset.width)),
                              height: Math.min(48, Math.max(16, asset.height)),
                            }}
                          />
                        </div>
                        <div className="mt-2 space-y-1">
                          <p className="truncate font-mono text-[11px] font-semibold">
                            {asset.filename}
                          </p>
                          <div className="flex items-center justify-between text-[11px] text-text-muted">
                            <span>
                              {asset.width}×{asset.height}
                            </span>
                            <Badge>{formatBytes(asset.size)}</Badge>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="mt-1 w-full"
                            onClick={() =>
                              downloadBlob(
                                base64ToBlob(asset.base64, asset.mimeType),
                                asset.filename,
                              )
                            }
                          >
                            <Download className="h-3 w-3" />
                            Save
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {[
                    { key: 'html', title: 'HTML <head> Snippet', code: pkg.htmlSnippet },
                    { key: 'manifest', title: 'site.webmanifest', code: pkg.webManifest },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="overflow-hidden rounded-lg border border-border-subtle bg-bg-secondary/40"
                    >
                      <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2 text-xs">
                        <span className="font-semibold">{item.title}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            if (await copyText(item.code)) {
                              setCopiedKey(item.key);
                              setTimeout(() => setCopiedKey(null), 1200);
                            }
                          }}
                        >
                          {copiedKey === item.key ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copy
                        </Button>
                      </div>
                      <pre className="overflow-x-auto p-3 font-mono text-[11px] text-text-secondary">
                        {item.code}
                      </pre>
                    </div>
                  ))}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </ToolWorkspaceShell>
  );
}
