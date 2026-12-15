import { useState, type ReactNode } from 'react';
import { ChevronDown, Info, ShieldCheck } from 'lucide-react';
import { Badge, Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/Button';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { formatBytes } from '@/utils/format';

export interface FaqEntry {
  q: string;
  a: string;
}

interface ToolWorkspaceShellProps {
  title: string;
  description: string;
  executionMode: 'Local · Browser' | 'Hybrid · Auto' | 'Server · ExifTool' | 'Server · Sharp';
  privacyNote: string;
  showWorkspaceFiles?: boolean;
  children: ReactNode;
  seoHeading?: string;
  seoParagraphs?: string[];
  faqs?: FaqEntry[];
}

export function ToolWorkspaceShell({
  title,
  description,
  executionMode,
  privacyNote,
  showWorkspaceFiles = true,
  children,
  seoHeading,
  seoParagraphs,
  faqs,
}: ToolWorkspaceShellProps) {
  const { files, activeFileId, setActiveFile, removeFile } = useWorkspaceStore();
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const badgeVariant = executionMode.startsWith('Local') ? 'success' : 'accent';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-border-subtle pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-text-primary sm:text-2xl">
              {title}
            </h1>
            <Badge variant={badgeVariant}>
              <ShieldCheck className="h-3 w-3" />
              {executionMode}
            </Badge>
          </div>
          <p className="max-w-2xl text-sm text-text-muted">{description}</p>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-border-subtle bg-bg-secondary px-3.5 py-2.5 text-xs text-text-secondary">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
        <span>{privacyNote}</span>
      </div>

      {showWorkspaceFiles && files.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-subtle bg-bg-secondary/50 p-2.5">
          <span className="px-1.5 text-[11px] font-medium uppercase tracking-wider text-text-muted">
            Session Queue ({files.length})
          </span>
          {files.map((item) => {
            const active = item.id === activeFileId;
            return (
              <div
                key={item.id}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs transition-colors',
                  active
                    ? 'border-accent bg-accent-soft text-text-primary'
                    : 'border-border-subtle bg-bg-primary text-text-secondary hover:border-border-strong',
                )}
              >
                <button
                  type="button"
                  onClick={() => setActiveFile(item.id)}
                  className="flex items-center gap-2 text-left"
                >
                  <img
                    src={item.previewUrl}
                    alt={item.name}
                    className="h-5 w-5 rounded object-cover"
                  />
                  <span className="max-w-[140px] truncate font-medium">{item.name}</span>
                  <span className="font-mono text-[11px] text-text-muted">
                    {formatBytes(item.size)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => removeFile(item.id)}
                  aria-label={`Remove ${item.name}`}
                  className="ml-1 rounded px-1 text-text-muted hover:bg-bg-tertiary hover:text-text-primary"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div>{children}</div>

      {(seoHeading || (faqs && faqs.length > 0)) && (
        <section className="mt-10 grid gap-6 border-t border-border-subtle pt-8 lg:grid-cols-2">
          {seoHeading && seoParagraphs && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold text-text-primary">{seoHeading}</h2>
              {seoParagraphs.map((p, idx) => (
                <p key={idx} className="text-sm leading-relaxed text-text-muted">
                  {p}
                </p>
              ))}
            </div>
          )}

          {faqs && faqs.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="text-base font-semibold text-text-primary">Frequently Asked Questions</h2>
              <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-bg-primary">
                {faqs.map((item, idx) => {
                  const open = openFaq === idx;
                  return (
                    <Card key={item.q} className="border-0 rounded-none bg-transparent">
                      <button
                        type="button"
                        onClick={() => setOpenFaq(open ? null : idx)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-text-primary hover:bg-bg-secondary/60"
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
                        <div className="px-4 pb-3.5 text-xs leading-relaxed text-text-muted">
                          {item.a}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
