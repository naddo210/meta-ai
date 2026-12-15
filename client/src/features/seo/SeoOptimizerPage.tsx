import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Archive,
  Check,
  Copy,
  Download,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { usePageSeo } from '@/hooks/usePageSeo';
import { postJson } from '@/services/apiClient';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { copyText, downloadBlob, formatBytes } from '@/utils/format';

interface SeoItemDraft {
  id: string;
  file: File;
  previewUrl: string;
  originalFilename: string;
  title: string;
  subject: string;
  location: string;
  targetFormat: string;
  suggestedFilename: string;
  altText: string;
  description: string;
  keywords: string;
  warnings: string[];
  recommendations: string[];
  extensionValid: boolean;
  width?: number;
  height?: number;
  size: number;
}

export function SeoOptimizerPage() {
  usePageSeo({
    title: 'Image SEO Optimizer — Filenames, Alt Text & Web Weight Audit',
    description:
      'Generate descriptive SEO filenames, edit clean alt text and title tags, audit image weight and dimensions, and batch-export renamed images.',
    path: '/image-seo-optimizer',
  });

  const { files, addFiles } = useWorkspaceStore();
  const [items, setItems] = useState<SeoItemDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setItems((prev) => {
      const existingIds = new Set(prev.map((p) => p.id));
      const next = [...prev];
      for (const f of files) {
        if (!existingIds.has(f.id)) {
          const ext = f.name.split('.').pop()?.toLowerCase() ?? 'webp';
          next.push({
            id: f.id,
            file: f.file,
            previewUrl: f.previewUrl,
            originalFilename: f.name,
            title: '',
            subject: '',
            location: '',
            targetFormat: ext === 'jpeg' ? 'jpg' : ext,
            suggestedFilename: f.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-'),
            altText: '',
            description: '',
            keywords: '',
            warnings: [],
            recommendations: [],
            extensionValid: true,
            width: f.width,
            height: f.height,
            size: f.size,
          });
        }
      }
      return next.filter((n) => files.some((f) => f.id === n.id));
    });
  }, [files]);

  const updateDraft = (id: string, patch: Partial<SeoItemDraft>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const generateAllSuggestions = async () => {
    if (items.length === 0) return;
    setBusy(true);
    try {
      const res = await postJson<{
        suggestions: Array<{
          originalFilename: string;
          suggestedFilename: string;
          extensionValid: boolean;
          warnings: string[];
          recommendations: string[];
        }>;
      }>('/api/seo/rename', {
        items: items.map((it) => ({
          originalFilename: it.originalFilename,
          title: it.title || undefined,
          subject: it.subject || undefined,
          location: it.location || undefined,
          targetFormat: it.targetFormat as 'jpg' | 'webp' | 'png' | 'avif',
          width: it.width,
          height: it.height,
          fileSize: it.size,
        })),
      });

      setItems((prev) =>
        prev.map((it, idx) => {
          const sug = res.suggestions[idx];
          if (!sug) return it;
          return {
            ...it,
            suggestedFilename: sug.suggestedFilename,
            extensionValid: sug.extensionValid,
            warnings: sug.warnings,
            recommendations: sug.recommendations,
          };
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  const tryOptionalAiAlt = async (it: SeoItemDraft) => {
    setAiMessage(null);
    const buf = await it.file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    const base64 = btoa(bin);

    const res = await postJson<{
      aiAlt?: { supported: boolean; altText: string | null; note: string };
    }>('/api/seo/rename', {
      items: [{ originalFilename: it.originalFilename }],
      aiAltRequest: {
        imageBase64: base64,
        mimeType: it.file.type || 'image/jpeg',
        contextHint: [it.title, it.subject, it.location].filter(Boolean).join(' '),
      },
    });

    if (res.aiAlt?.altText) {
      updateDraft(it.id, { altText: res.aiAlt.altText });
    }
    if (res.aiAlt?.note) {
      setAiMessage(res.aiAlt.note);
    }
  };

  const downloadRenamedZip = async () => {
    const zip = new JSZip();
    for (const it of items) {
      const safeName = it.suggestedFilename.trim() || it.originalFilename;
      zip.file(safeName, it.file);
    }
    const manifest = items.map((it) => ({
      originalFilename: it.originalFilename,
      seoFilename: it.suggestedFilename,
      alt: it.altText,
      title: it.title,
      description: it.description,
      keywords: it.keywords,
    }));
    zip.file('seo-metadata.json', JSON.stringify(manifest, null, 2));
    const blob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(blob, 'pixelforge-seo-renamed.zip');
  };

  return (
    <ToolWorkspaceShell
      title="Image SEO Optimizer"
      description="Create clean descriptive filenames, edit accessible alt attributes, audit Core Web Vitals image weight, and export renamed bundles."
      executionMode="Local · Browser"
      privacyNote="Filename generation and image SEO audits run locally and via lightweight JSON rules without keyword stuffing. Optional AI alt text is off unless an API key is configured on the server."
    >
      <div className="space-y-6">
        <DropZone
          multiple
          compact={items.length > 0}
          onFilesAccepted={async (accepted) => {
            await addFiles(accepted);
          }}
          title="Drop images to optimize filenames & SEO attributes"
          subtitle="Turn generic IMG_20261215_001.jpg names into clean web-ready slugs."
        />

        {items.length > 0 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button onClick={generateAllSuggestions} disabled={busy}>
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Generate &amp; Audit SEO Slugs
                </Button>
                <Button variant="outline" onClick={downloadRenamedZip}>
                  <Archive className="h-4 w-4" />
                  Download Renamed ZIP
                </Button>
              </div>
              {aiMessage && <Badge variant="warning">{aiMessage}</Badge>}
            </div>

            <div className="space-y-4">
              {items.map((it) => {
                const htmlSnippet = `<img src="/images/${it.suggestedFilename}" alt="${it.altText.replace(/"/g, '&quot;')}"${it.title ? ` title="${it.title.replace(/"/g, '&quot;')}"` : ''}${it.width && it.height ? ` width="${it.width}" height="${it.height}"` : ''} loading="lazy" />`;
                return (
                  <Card key={it.id}>
                    <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <img
                          src={it.previewUrl}
                          alt={it.altText || it.originalFilename}
                          className="h-10 w-10 rounded border border-border-subtle object-cover"
                        />
                        <div>
                          <CardTitle className="font-mono text-xs">{it.originalFilename}</CardTitle>
                          <p className="text-[11px] text-text-muted">
                            {formatBytes(it.size)} · {it.width ?? '?'}×{it.height ?? '?'}px
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={it.size > 250 * 1024 ? 'warning' : 'success'}>
                          {it.size > 250 * 1024 ? 'Heavy for LCP' : 'Web-friendly size'}
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => downloadBlob(it.file, it.suggestedFilename)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Save As
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4 text-xs">
                      <div className="grid gap-3 sm:grid-cols-4">
                        <label className="space-y-1">
                          <span className="font-medium text-text-secondary">Image Title / Topic</span>
                          <input
                            value={it.title}
                            onChange={(e) => updateDraft(it.id, { title: e.target.value })}
                            placeholder="Modern Interior Wall Art"
                            className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-medium text-text-secondary">Subject / Context</span>
                          <input
                            value={it.subject}
                            onChange={(e) => updateDraft(it.id, { subject: e.target.value })}
                            placeholder="minimalist living room"
                            className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-medium text-text-secondary">Location (optional)</span>
                          <input
                            value={it.location}
                            onChange={(e) => updateDraft(it.id, { location: e.target.value })}
                            placeholder="Mumbai"
                            className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-medium text-text-secondary">Suggested Filename</span>
                          <input
                            value={it.suggestedFilename}
                            onChange={(e) =>
                              updateDraft(it.id, { suggestedFilename: e.target.value })
                            }
                            className="h-8 w-full rounded-lg border border-accent/50 bg-bg-primary px-2.5 font-mono text-xs"
                          />
                        </label>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-text-secondary">
                              Accessible Alt Text ({it.altText.length}/125 chars recommended)
                            </span>
                            <button
                              type="button"
                              onClick={() => void tryOptionalAiAlt(it)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                            >
                              <Sparkles className="h-3 w-3" />
                              AI Suggest (if configured)
                            </button>
                          </div>
                          <input
                            value={it.altText}
                            onChange={(e) => updateDraft(it.id, { altText: e.target.value })}
                            placeholder="Concise description of what is visible in the image"
                            className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-medium text-text-secondary">
                            Keywords / Tags (for asset cataloging)
                          </span>
                          <input
                            value={it.keywords}
                            onChange={(e) => updateDraft(it.id, { keywords: e.target.value })}
                            placeholder="interior, wall art, minimalist"
                            className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs"
                          />
                        </label>
                      </div>

                      {(it.warnings.length > 0 || it.recommendations.length > 0) && (
                        <div className="space-y-1 rounded-lg bg-bg-secondary p-3">
                          {it.warnings.map((w) => (
                            <p
                              key={w}
                              className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300"
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              {w}
                            </p>
                          ))}
                          {it.recommendations.map((r) => (
                            <p key={r} className="text-[11px] text-text-muted">
                              • {r}
                            </p>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-secondary px-3 py-2">
                        <code className="truncate font-mono text-[11px] text-text-secondary">
                          {htmlSnippet}
                        </code>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            if (await copyText(htmlSnippet)) {
                              setCopiedId(it.id);
                              setTimeout(() => setCopiedId(null), 1200);
                            }
                          }}
                        >
                          {copiedId === it.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copy HTML
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ToolWorkspaceShell>
  );
}
