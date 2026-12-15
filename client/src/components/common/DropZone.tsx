import { useRef, useState } from 'react';
import { AlertCircle, FolderOpen, ImagePlus, UploadCloud } from 'lucide-react';
import { Button, cn } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Card';

const MAX_CLIENT_FILE_MB = 25;

interface DropZoneProps {
  onFilesAccepted: (files: File[]) => Promise<void> | void;
  multiple?: boolean;
  allowFolder?: boolean;
  accept?: string;
  supportedLabel?: string;
  maxSizeMb?: number;
  compact?: boolean;
  title?: string;
  subtitle?: string;
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|avif|gif|svg|tiff?)$/i;

export function DropZone({
  onFilesAccepted,
  multiple = false,
  allowFolder = false,
  accept = 'image/jpeg,image/png,image/webp,image/avif,image/gif,image/svg+xml,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.gif,.svg,.tif,.tiff',
  supportedLabel = 'JPG, PNG, WebP, AVIF, GIF, SVG, TIFF',
  maxSizeMb = MAX_CLIENT_FILE_MB,
  compact = false,
  title = 'Drop images here or click to browse',
  subtitle = 'Files are analyzed immediately. Browser-capable tools never leave your device.',
}: DropZoneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const handleIncoming = async (rawList: FileList | File[]) => {
    setValidationError(null);
    const list = Array.from(rawList);
    if (!list.length) return;

    const maxBytes = maxSizeMb * 1024 * 1024;
    const valid: File[] = [];
    const rejected: string[] = [];

    for (const f of list) {
      const isSvgAcceptOnly = accept === '.svg,image/svg+xml';
      const matchesType = isSvgAcceptOnly
        ? f.type === 'image/svg+xml' || /\.svg$/i.test(f.name)
        : f.type.startsWith('image/') || IMAGE_EXT_RE.test(f.name);

      if (!matchesType) {
        rejected.push(`${f.name} (unsupported file type)`);
        continue;
      }
      if (f.size === 0) {
        rejected.push(`${f.name} (empty file)`);
        continue;
      }
      if (f.size > maxBytes) {
        rejected.push(`${f.name} (exceeds ${maxSizeMb} MB limit)`);
        continue;
      }
      valid.push(f);
    }

    if (rejected.length > 0) {
      setValidationError(
        `Skipped ${rejected.length} file${rejected.length > 1 ? 's' : ''}: ${rejected.slice(0, 2).join(', ')}${rejected.length > 2 ? '…' : ''}`,
      );
    }

    if (valid.length === 0) return;

    const selected = multiple ? valid : [valid[0]];
    setProgress(25);
    try {
      await onFilesAccepted(selected);
      setProgress(100);
      setTimeout(() => setProgress(null), 450);
    } catch (err) {
      setProgress(null);
      setValidationError(err instanceof Error ? err.message : 'Failed to load image.');
    }
  };

  return (
    <div className="space-y-2">
      <div
        role="button"
        tabIndex={0}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files?.length) {
            void handleIncoming(e.dataTransfer.files);
          }
        }}
        className={cn(
          'group relative flex flex-col items-center justify-center rounded-xl border border-dashed text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
          isDragging
            ? 'border-accent bg-accent-soft/70'
            : 'border-border-strong bg-bg-secondary/60 hover:border-accent/60 hover:bg-bg-secondary',
          compact ? 'px-5 py-6' : 'px-6 py-11 sm:py-14',
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleIncoming(e.target.files);
              e.target.value = '';
            }
          }}
        />
        {allowFolder && (
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleIncoming(e.target.files);
                e.target.value = '';
              }
            }}
          />
        )}

        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg border border-border-subtle bg-bg-primary text-accent shadow-xs transition-transform group-hover:scale-105">
          {isDragging ? <ImagePlus className="h-5 w-5" /> : <UploadCloud className="h-5 w-5" />}
        </div>

        <p className="text-sm font-semibold text-text-primary">{title}</p>
        <p className="mt-1 max-w-md text-xs text-text-muted">{subtitle}</p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            Select {multiple ? 'Images' : 'Image'}
          </Button>
          {allowFolder && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                folderInputRef.current?.click();
              }}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Upload Folder
            </Button>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-text-muted">
          <Badge>{supportedLabel}</Badge>
          <Badge>Max {maxSizeMb} MB per file</Badge>
          {multiple && <Badge>Batch ready</Badge>}
        </div>

        {progress !== null && (
          <div className="mt-4 h-1 w-48 overflow-hidden rounded-full bg-bg-tertiary">
            <div
              className="h-full bg-accent transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </div>

      {validationError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}
    </div>
  );
}
