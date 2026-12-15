import { useEffect, useState } from 'react';
import { Check, Copy, Download, Loader2, Palette } from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Slider } from '@/components/ui/Controls';
import { usePageSeo } from '@/hooks/usePageSeo';
import { extractDominantColors, type ExtractedColor } from '@/services/browserImageEngine';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { copyText, downloadBlob, sanitizeBaseFilename } from '@/utils/format';

const TOKEN_NAMES = [
  'primary',
  'secondary',
  'accent',
  'surface',
  'muted',
  'highlight',
  'detail',
  'shadow',
  'neutral',
  'contrast',
];

export function ColorPalettePage() {
  usePageSeo({
    title: 'Color Palette Extractor — HEX, RGB, HSL, CSS Variables & JSON',
    description:
      'Extract dominant color palettes from any image locally in your browser. Inspect HEX, RGB, HSL codes and export CSS custom properties or JSON.',
    path: '/color-palette-extractor',
  });

  const { files, activeFileId, addFiles, setActiveFile } = useWorkspaceStore();
  const activeFile = files.find((f) => f.id === activeFileId) ?? files[0] ?? null;

  const [colorCount, setColorCount] = useState(6);
  const [colors, setColors] = useState<ExtractedColor[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);

  useEffect(() => {
    if (!activeFile) {
      setColors([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    extractDominantColors(activeFile.file, colorCount)
      .then((res) => {
        if (!cancelled) setColors(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeFile?.id, colorCount]);

  const cssVariables = colors.length
    ? `:root {\n${colors
        .map((c, idx) => `  --color-${TOKEN_NAMES[idx] ?? `tone-${idx + 1}`}: ${c.hex};`)
        .join('\n')}\n}`
    : '';

  const jsonExport = colors.length ? JSON.stringify(colors, null, 2) : '';

  const copyWithFeedback = async (val: string) => {
    if (await copyText(val)) {
      setCopiedValue(val);
      setTimeout(() => setCopiedValue(null), 1200);
    }
  };

  return (
    <ToolWorkspaceShell
      title="Color Palette Extractor"
      description="Analyze dominant colors from any image and export real HEX, RGB, HSL values, CSS variables, and JSON palettes."
      executionMode="Local · Browser"
      privacyNote="Color quantization runs 100% locally in your browser using Canvas pixel clustering."
    >
      {!activeFile ? (
        <DropZone
          onFilesAccepted={async (accepted) => {
            const added = await addFiles(accepted);
            if (added[0]) setActiveFile(added[0].id);
          }}
          title="Drop an image to extract its color palette"
          subtitle="Computes dominant swatches, HEX/RGB/HSL values, and CSS custom properties."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-accent" />
                Source Image
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="checkerboard-bg flex h-56 items-center justify-center rounded-lg border border-border-subtle p-2">
                <img
                  src={activeFile.previewUrl}
                  alt={activeFile.name}
                  className="max-h-full max-w-full object-contain"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="font-medium text-text-secondary">Dominant Colors</span>
                  <span className="font-mono text-accent">{colorCount}</span>
                </div>
                <Slider value={colorCount} min={3} max={10} onValueChange={setColorCount} />
              </div>

              <DropZone
                compact
                onFilesAccepted={async (accepted) => {
                  const added = await addFiles(accepted);
                  if (added[0]) setActiveFile(added[0].id);
                }}
                title="Try another image"
                subtitle=""
              />
            </CardContent>
          </Card>

          <Card className="lg:col-span-8">
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Extracted Swatches</CardTitle>
              {colors.length > 0 && (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => copyWithFeedback(cssVariables)}
                  >
                    {copiedValue === cssVariables ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Copy CSS
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadBlob(
                        new Blob([jsonExport], { type: 'application/json' }),
                        `${sanitizeBaseFilename(activeFile.name)}-palette.json`,
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export JSON
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent className="space-y-5">
              {loading ? (
                <div className="flex items-center gap-2 py-8 text-xs text-text-muted">
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                  <span>Sampling pixels…</span>
                </div>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {colors.map((c) => (
                      <div
                        key={c.hex}
                        className="overflow-hidden rounded-xl border border-border-subtle bg-bg-secondary/40 text-xs"
                      >
                        <div className="h-16 w-full" style={{ backgroundColor: c.hex }} />
                        <div className="space-y-1.5 p-3">
                          <div className="flex items-center justify-between">
                            <button
                              type="button"
                              onClick={() => copyWithFeedback(c.hex)}
                              className="font-mono text-sm font-semibold hover:text-accent"
                            >
                              {c.hex}
                            </button>
                            <Badge>{c.percentage}%</Badge>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyWithFeedback(c.rgb)}
                            className="block w-full truncate text-left font-mono text-[11px] text-text-muted hover:text-text-primary"
                          >
                            {c.rgb}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyWithFeedback(c.hsl)}
                            className="block w-full truncate text-left font-mono text-[11px] text-text-muted hover:text-text-primary"
                          >
                            {c.hsl}
                          </button>
                          {copiedValue &&
                            (copiedValue === c.hex ||
                              copiedValue === c.rgb ||
                              copiedValue === c.hsl) && (
                              <span className="inline-block text-[10px] font-medium text-emerald-600">
                                Copied {copiedValue}
                              </span>
                            )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {cssVariables && (
                    <div className="overflow-hidden rounded-lg border border-border-subtle bg-bg-secondary/40">
                      <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2 text-xs">
                        <span className="font-semibold">CSS Custom Properties</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => copyWithFeedback(cssVariables)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Copy CSS
                        </Button>
                      </div>
                      <pre className="overflow-x-auto p-3 font-mono text-[11px] text-text-secondary">
                        {cssVariables}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </ToolWorkspaceShell>
  );
}
