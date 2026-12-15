import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Code2,
  Cpu,
  Eraser,
  FileCode2,
  FileImage,
  FolderArchive,
  Layers,
  LayoutGrid,
  LockOpen,
  Maximize2,
  Minimize2,
  Palette,
  RefreshCw,
  ScanSearch,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { Button, cn } from '@/components/ui/Button';
import { Badge, Card, CardContent } from '@/components/ui/Card';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { formatBytes } from '@/utils/format';
import { TOOLS_REGISTRY } from '@/utils/toolsRegistry';

const HOMEPAGE_FAQS = [
  {
    q: 'Do I need an account or subscription to use PixelForge?',
    a: 'No. Every tool in PixelForge is completely free and open to the public with zero login, zero signup, and zero paywalls.',
  },
  {
    q: 'Are my uploaded images stored on your servers?',
    a: 'No. Browser-compatible operations run locally on your device using Canvas and Web Workers. Operations requiring Sharp or ExifTool run ephemerally in isolated temporary files and are deleted immediately after processing.',
  },
  {
    q: 'Can you compress any image down to 10–15 KB?',
    a: 'PixelForge runs an iterative quality, format, and optional dimension search to hit 10–15 KB targets whenever technically feasible. If preserving large pixel dimensions makes a tiny file size impossible without severe degradation, PixelForge warns you honestly instead of guessing.',
  },
  {
    q: 'Which image formats are supported?',
    a: 'PixelForge supports JPEG, JPG, PNG, WebP, AVIF, GIF, SVG, and TIFF (where supported by format rules and target operations).',
  },
];

const ICON_BY_ID: Record<string, typeof Minimize2> = {
  compressor: Minimize2,
  converter: RefreshCw,
  resizer: Maximize2,
  bulk: FolderArchive,
  'metadata-editor': Tag,
  'metadata-cleaner': Eraser,
  seo: Search,
  analyzer: ScanSearch,
  responsive: LayoutGrid,
  svg: FileCode2,
  favicon: Sparkles,
  base64: FileImage,
  palette: Palette,
};

export function HomePage() {
  const navigate = useNavigate();
  const { files, addFiles, setActiveFile, totalProcessedCount, totalBytesSaved } =
    useWorkspaceStore();
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  usePageSeo({
    title: 'PixelForge — Your Images. Smaller. Smarter. Better.',
    description:
      'All-in-one free image optimization and developer toolkit. Compress to 10-15 KB targets, convert formats, edit or clean EXIF/IPTC/XMP metadata, resize, and generate developer assets without registration.',
    path: '/',
  });

  const popularTools = TOOLS_REGISTRY.filter((t) => t.popular);
  const devTools = TOOLS_REGISTRY.filter((t) => t.category === 'developer');

  return (
    <div className="mx-auto max-w-6xl space-y-16 pb-12">
      {/* Hero */}
      <section className="space-y-6 pt-4 text-center sm:pt-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-bg-secondary px-3 py-1 text-xs font-medium text-text-secondary">
          <LockOpen className="h-3.5 w-3.5 text-accent" />
          <span>100% Free · No Login · Hybrid Local &amp; Sharp/ExifTool Engine</span>
        </div>

        <h1 className="mx-auto max-w-3xl text-3xl font-bold tracking-tight text-text-primary sm:text-5xl">
          Your Images. Smaller. Smarter. Better.
        </h1>

        <p className="mx-auto max-w-2xl text-sm leading-relaxed text-text-muted sm:text-base">
          Everything you need to compress, convert, clean and optimize images. Built for
          developers, designers and creators.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button size="lg" onClick={() => navigate('/image-compressor')}>
            Start Optimizing
            <ArrowRight className="h-4 w-4" />
          </Button>
          <a
            href="#tools"
            className="inline-flex h-11 items-center justify-center rounded-lg border border-border-subtle bg-bg-primary px-5 text-sm font-medium text-text-primary transition-colors hover:bg-bg-secondary"
          >
            Explore All Tools
          </a>
        </div>
      </section>

      {/* Section 1: Main Upload Workspace */}
      <section className="space-y-4">
        <DropZone
          multiple
          allowFolder
          onFilesAccepted={async (accepted) => {
            const added = await addFiles(accepted);
            if (added[0]) setActiveFile(added[0].id);
          }}
          title="Drop images or a folder here to start immediately"
          subtitle="Click to browse or drag & drop multiple assets. Jump straight into compression, conversion, metadata editing, or bulk processing."
        />

        {files.length > 0 && (
          <Card className="border-accent/30 bg-bg-secondary/40">
            <CardContent className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-text-primary">
                    {files.length} {files.length === 1 ? 'image' : 'images'} loaded in session
                    workspace
                  </p>
                  <p className="text-xs text-text-muted">
                    Select any tool below to process immediately without re-uploading.
                  </p>
                </div>
                {totalProcessedCount > 0 && (
                  <Badge variant="success">
                    {totalProcessedCount} processed · {formatBytes(totalBytesSaved)} saved
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {files.slice(0, 6).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2 rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs"
                  >
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="h-6 w-6 rounded object-cover"
                    />
                    <span className="max-w-[140px] truncate font-medium">{item.name}</span>
                    <span className="font-mono text-[11px] text-text-muted">
                      {formatBytes(item.size)}
                      {item.width && item.height ? ` · ${item.width}×${item.height}` : ''}
                    </span>
                  </div>
                ))}
                {files.length > 6 && <Badge>+{files.length - 6} more</Badge>}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => navigate('/image-compressor')}>
                  <Minimize2 className="h-3.5 w-3.5" />
                  Compress
                </Button>
                <Button size="sm" variant="secondary" onClick={() => navigate('/image-converter')}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Convert Format
                </Button>
                <Button size="sm" variant="secondary" onClick={() => navigate('/image-resizer')}>
                  <Maximize2 className="h-3.5 w-3.5" />
                  Resize
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate('/image-metadata-editor')}
                >
                  <Tag className="h-3.5 w-3.5" />
                  Metadata Editor
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate('/image-metadata-cleaner')}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Clean Metadata
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigate('/bulk-image-processor')}
                >
                  <FolderArchive className="h-3.5 w-3.5" />
                  Bulk Process ({files.length})
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </section>

      {/* Section 2: Popular Image Tools */}
      <section id="tools" className="space-y-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-text-primary">
              Popular Image Tools
            </h2>
            <p className="mt-1 text-sm text-text-muted">
              Production-grade pipelines built for speed, accuracy, and predictable output sizes.
            </p>
          </div>
          <Link
            to="/image-seo-optimizer"
            className="hidden items-center gap-1 text-xs font-medium text-accent hover:underline sm:inline-flex"
          >
            SEO Image Optimizer
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {popularTools.map((tool) => {
            const Icon = ICON_BY_ID[tool.id] ?? Minimize2;
            return (
              <Link key={tool.id} to={tool.path} className="group">
                <Card className="h-full transition-colors group-hover:border-accent/60 group-hover:bg-bg-secondary/40">
                  <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-bg-secondary text-accent">
                          <Icon className="h-4 w-4" />
                        </div>
                        <Badge
                          variant={tool.executionMode.startsWith('Local') ? 'success' : 'neutral'}
                        >
                          {tool.executionMode}
                        </Badge>
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-text-primary group-hover:text-accent">
                          {tool.name}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-text-muted">
                          {tool.description}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-xs font-medium text-text-secondary group-hover:text-accent">
                      <span>Open tool</span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Section 3: Why PixelForge */}
      <section id="features" className="space-y-5">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-text-primary">Why PixelForge?</h2>
          <p className="mt-1 text-sm text-text-muted">
            Engineered as an open developer utility rather than a gated SaaS funnel.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              icon: LockOpen,
              title: 'No login required',
              body: 'Every compressor, converter, metadata tool, and developer generator opens directly with zero registration.',
            },
            {
              icon: CheckCircle2,
              title: 'Free public access',
              body: 'No paywalls, watermarks, daily token limits, or pro-tier restrictions.',
            },
            {
              icon: ShieldCheck,
              title: 'Privacy-first processing',
              body: 'Browser Canvas and Web Workers handle local jobs on-device; temporary server files auto-delete immediately.',
            },
            {
              icon: Layers,
              title: 'Multiple image formats',
              body: 'Full support across JPEG, JPG, PNG, WebP, AVIF, GIF, SVG, and TIFF with verified output signatures.',
            },
            {
              icon: FolderArchive,
              title: 'Bulk image processing',
              body: 'Drop entire folders, process with bounded concurrency, track per-file savings, and download as a clean ZIP.',
            },
            {
              icon: Cpu,
              title: 'Developer-friendly utilities',
              body: 'Responsive <picture> srcset generator, SVGO minifier, multi-size ICO favicons, Base64, and palette CSS exports.',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} className="bg-bg-secondary/35">
                <CardContent className="space-y-2 p-5">
                  <Icon className="h-4 w-4 text-accent" />
                  <h3 className="text-sm font-semibold text-text-primary">{item.title}</h3>
                  <p className="text-xs leading-relaxed text-text-muted">{item.body}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Section 4: Workflow */}
      <section className="space-y-5">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-text-primary">
            Image Optimization Workflow
          </h2>
          <p className="mt-1 text-sm text-text-muted">
            One consistent, predictable pipeline across all 13 tools.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { step: '01', label: 'Upload Image', desc: 'Drop files or folders with magic-byte checks' },
            { step: '02', label: 'Select Tool', desc: 'Compress, convert, clean, resize, or inspect' },
            { step: '03', label: 'Configure', desc: 'Target KB, quality, dimensions, or metadata' },
            { step: '04', label: 'Process', desc: 'Local worker or Sharp / ExifTool backend' },
            { step: '05', label: 'Compare', desc: 'Before/after slider & real byte metrics' },
            { step: '06', label: 'Download', desc: 'Single file, code snippet, or batch ZIP' },
          ].map((w) => (
            <div
              key={w.step}
              className="rounded-xl border border-border-subtle bg-bg-primary p-4"
            >
              <span className="font-mono text-[11px] font-semibold text-accent">{w.step}</span>
              <p className="mt-1 text-sm font-semibold text-text-primary">{w.label}</p>
              <p className="mt-1 text-xs text-text-muted">{w.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 5: Developer Utilities */}
      <section className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-accent" />
              <h2 className="text-xl font-semibold tracking-tight text-text-primary">
                Developer Utilities
              </h2>
            </div>
            <p className="mt-1 text-sm text-text-muted">
              Ready-to-ship assets, snippets, and format diagnostics for modern frontend builds.
            </p>
          </div>
          <Link
            to="/image-seo-optimizer"
            className="text-xs font-medium text-accent hover:underline"
          >
            + SEO Optimizer
          </Link>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {devTools.map((tool) => {
            const Icon = ICON_BY_ID[tool.id] ?? Code2;
            return (
              <Link key={tool.id} to={tool.path} className="group">
                <Card className="h-full transition-colors group-hover:border-accent/60">
                  <CardContent className="flex items-start gap-3 p-4">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-bg-secondary text-accent">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-text-primary group-hover:text-accent">
                        {tool.name}
                      </h3>
                      <p className="mt-1 text-xs text-text-muted">{tool.description}</p>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Section 6: FAQ */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-text-primary">
          Frequently Asked Questions
        </h2>
        <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-bg-primary">
          {HOMEPAGE_FAQS.map((item, idx) => {
            const open = openFaq === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(open ? null : idx)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left text-sm font-medium text-text-primary hover:bg-bg-secondary/60"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={cn(
                      'h-4 w-4 shrink-0 text-text-muted transition-transform',
                      open && 'rotate-180',
                    )}
                  />
                </button>
                {open && (
                  <p className="px-5 pb-4 text-xs leading-relaxed text-text-muted">{item.a}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
