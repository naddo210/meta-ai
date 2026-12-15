import { useEffect, useState } from 'react';
import { Check, Copy, Loader2, ScanSearch } from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { usePageSeo } from '@/hooks/usePageSeo';
import { analyzeImageLocally, type BrowserImageAnalysis } from '@/services/browserImageEngine';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { copyText, formatBytes } from '@/utils/format';

export function ImageAnalyzerPage() {
  usePageSeo({
    title: 'Image Analyzer — Inspect Dimensions, Format, Alpha & Complexity',
    description:
      'Analyze image dimensions, aspect ratio, file signature format, color mode, transparency, pixel count, visual complexity, and metadata locally in your browser.',
    path: '/image-analyzer',
  });

  const { files, activeFileId, addFiles, setActiveFile } = useWorkspaceStore();
  const activeFile = files.find((f) => f.id === activeFileId) ?? files[0] ?? null;

  const [analysis, setAnalysis] = useState<BrowserImageAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeFile) {
      setAnalysis(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    analyzeImageLocally(activeFile.file)
      .then((res) => {
        if (!cancelled) setAnalysis(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Analysis failed.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeFile?.id]);

  const handleCopyReport = async () => {
    if (!analysis || !activeFile) return;
    const report = JSON.stringify({ filename: activeFile.name, ...analysis }, null, 2);
    if (await copyText(report)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <ToolWorkspaceShell
      title="Image Analyzer"
      description="Inspect magic-byte container format, pixel geometry, color channels, alpha transparency, estimated complexity, and embedded metadata availability."
      executionMode="Local · Browser"
      privacyNote="Image inspection runs 100% locally in your browser via Canvas pixel sampling, magic-byte inspection, and exifr."
    >
      {!activeFile ? (
        <DropZone
          onFilesAccepted={async (accepted) => {
            const added = await addFiles(accepted);
            if (added[0]) setActiveFile(added[0].id);
          }}
          title="Drop an image to inspect technical properties"
          subtitle="Reveals spoofed extensions, alpha channels, pixel count, and metadata tags."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ScanSearch className="h-4 w-4 text-accent" />
                Preview
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="checkerboard-bg flex h-72 items-center justify-center overflow-hidden rounded-lg border border-border-subtle">
                <img
                  src={activeFile.previewUrl}
                  alt={activeFile.name}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <DropZone
                compact
                onFilesAccepted={async (accepted) => {
                  const added = await addFiles(accepted);
                  if (added[0]) setActiveFile(added[0].id);
                }}
                title="Analyze another image"
                subtitle=""
              />
            </CardContent>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Technical Inspection Report</CardTitle>
              {analysis && (
                <Button size="sm" variant="outline" onClick={handleCopyReport}>
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  Copy JSON Report
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {loading && (
                <div className="flex items-center gap-2 py-8 text-xs text-text-muted">
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                  <span>Scanning pixel buffer and binary headers…</span>
                </div>
              )}
              {error && <p className="text-xs text-red-600">{error}</p>}

              {analysis && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {[
                      { label: 'Dimensions', val: `${analysis.width} × ${analysis.height} px` },
                      { label: 'Aspect Ratio', val: analysis.aspectRatio },
                      { label: 'File Size', val: formatBytes(analysis.fileSize) },
                      { label: 'MIME Type', val: analysis.mimeType },
                      { label: 'File Extension', val: `.${analysis.extension || 'none'}` },
                      { label: 'Verified Format', val: analysis.detectedFormat.toUpperCase() },
                      { label: 'Color Mode', val: analysis.colorMode },
                      { label: 'Transparency', val: analysis.hasTransparency ? 'Yes (Alpha)' : 'Opaque' },
                      { label: 'Pixel Count', val: analysis.pixelCount.toLocaleString() },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="rounded-lg border border-border-subtle bg-bg-secondary/50 p-3"
                      >
                        <p className="text-[11px] text-text-muted">{row.label}</p>
                        <p className="mt-1 font-mono text-xs font-semibold text-text-primary">
                          {row.val}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-lg border border-border-subtle bg-bg-secondary/40 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-text-primary">
                        Estimated Visual Complexity
                      </span>
                      <Badge variant="accent">
                        {analysis.complexityScore}/100 · {analysis.complexityLabel}
                      </Badge>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-bg-tertiary">
                      <div
                        className="h-full bg-accent"
                        style={{ width: `${analysis.complexityScore}%` }}
                      />
                    </div>
                  </div>

                  <div className="rounded-lg border border-border-subtle bg-bg-secondary/40 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-text-primary">Metadata Availability</span>
                      <Badge variant={analysis.hasMetadata ? 'warning' : 'success'}>
                        {analysis.hasMetadata
                          ? `${analysis.metadataKeys.length} readable keys found`
                          : 'No EXIF/XMP/IPTC found'}
                      </Badge>
                    </div>
                    {analysis.metadataKeys.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {analysis.metadataKeys.slice(0, 20).map((k) => (
                          <Badge key={k} className="font-mono text-[10px]">
                            {k}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </ToolWorkspaceShell>
  );
}
