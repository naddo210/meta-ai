import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  Code2,
  Copyright,
  Download,
  FileJson,
  FileText,
  Info,
  Loader2,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Star,
  Tag,
  X,
} from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button, cn } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { usePageSeo } from '@/hooks/usePageSeo';
import { postFormDataForJson } from '@/services/apiClient';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { StructuredMetadata } from '@/types';
import { base64ToBlob, downloadBlob, formatBytes, sanitizeBaseFilename } from '@/utils/format';

interface MetadataEditResponse {
  filename: string;
  format: string;
  mimeType: string;
  originalSize: number;
  outputSize: number;
  verified: boolean;
  updatedFields: Array<{ field: string; value: unknown; mappedTags: string[] }>;
  rejectedOrUnsupportedFields: Array<{ field: string; reason: string }>;
  formatNotes: string[];
  metadata: StructuredMetadata;
  imageBase64: string;
}

type FieldId =
  | 'content.description'
  | 'content.title'
  | 'content.keywords'
  | 'content.documentName'
  | 'content.userComment'
  | 'authorCopyright.artist'
  | 'authorCopyright.copyright'
  | 'authorCopyright.creator'
  | 'authorCopyright.usageTerms'
  | 'xmpPanel.creatorTool'
  | 'xmpPanel.rating'
  | 'xmpPanel.label';

interface DraftFields {
  'content.description': string;
  'content.title': string;
  'content.keywords': string;
  'content.documentName': string;
  'content.userComment': string;
  'authorCopyright.artist': string;
  'authorCopyright.copyright': string;
  'authorCopyright.creator': string;
  'authorCopyright.usageTerms': string;
  'xmpPanel.creatorTool': string;
  'xmpPanel.rating': number | null;
  'xmpPanel.label': string;
}

const EMPTY_DRAFT: DraftFields = {
  'content.description': '',
  'content.title': '',
  'content.keywords': '',
  'content.documentName': '',
  'content.userComment': '',
  'authorCopyright.artist': '',
  'authorCopyright.copyright': '',
  'authorCopyright.creator': '',
  'authorCopyright.usageTerms': '',
  'xmpPanel.creatorTool': '',
  'xmpPanel.rating': null,
  'xmpPanel.label': '',
};

const LABEL_SUGGESTIONS = ['Red', 'Yellow', 'Green', 'Blue', 'Purple', 'Approved', 'Review'];
const ALL_FIELD_IDS: FieldId[] = Object.keys(EMPTY_DRAFT) as FieldId[];

function metadataToDraft(m: StructuredMetadata): DraftFields {
  return {
    'content.description': m.content.description ?? '',
    'content.title': m.content.title ?? '',
    'content.keywords': m.content.keywords.join(', '),
    'content.documentName': m.content.documentName ?? '',
    'content.userComment': m.content.userComment ?? '',
    'authorCopyright.artist': m.authorCopyright.artist ?? '',
    'authorCopyright.copyright': m.authorCopyright.copyright ?? '',
    'authorCopyright.creator': m.authorCopyright.creator ?? '',
    'authorCopyright.usageTerms': m.authorCopyright.usageTerms ?? '',
    'xmpPanel.creatorTool': m.xmpPanel.creatorTool ?? '',
    'xmpPanel.rating': m.xmpPanel.rating,
    'xmpPanel.label': m.xmpPanel.label ?? '',
  };
}

function toInputString(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}

interface AccordionSectionProps {
  title: string;
  subtitle: string;
  icon: typeof FileText;
  open: boolean;
  onToggle: () => void;
  badgeText?: string;
  children: ReactNode;
}

function AccordionSection({
  title,
  subtitle,
  icon: Icon,
  open,
  onToggle,
  badgeText,
  children,
}: AccordionSectionProps) {
  return (
    <div className="overflow-hidden rounded-xl border border-border-subtle bg-[#fbfaf7] dark:bg-bg-secondary/45">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.03]"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-bg-primary text-accent">
            <Icon className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-text-primary">{title}</h2>
              {badgeText && <Badge variant="neutral">{badgeText}</Badge>}
            </div>
            <p className="text-[11px] text-text-muted">{subtitle}</p>
          </div>
        </div>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-text-muted transition-transform duration-200',
            open && 'rotate-180',
          )}
        />
      </button>

      {open && (
        <div className="divide-y divide-border-subtle border-t border-border-subtle bg-bg-primary/90 dark:bg-bg-primary/60">
          {children}
        </div>
      )}
    </div>
  );
}

export function MetadataEditorPage() {
  usePageSeo({
    title: 'Image Metadata Editor — Content, Author & Copyright, XMP & EXIF',
    description:
      'Read, edit, and verify Content, Author & Copyright, XMP (Creator Tool, Rating, Label), EXIF, IPTC, and GPS metadata tags using ExifTool without modifying pixels.',
    path: '/image-metadata-editor',
  });

  const { files, activeFileId, addFiles, setActiveFile, recordOperation } = useWorkspaceStore();
  const activeFile = files.find((f) => f.id === activeFileId) ?? files[0] ?? null;

  const [loading, setLoading] = useState(false);
  const [savingField, setSavingField] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Keep original untouched file & original metadata snapshot, plus latest modified working Blob
  const [workingBlob, setWorkingBlob] = useState<Blob | null>(null);
  const [workingFilename, setWorkingFilename] = useState<string>('');
  const [originalMetadata, setOriginalMetadata] = useState<StructuredMetadata | null>(null);
  const [metadata, setMetadata] = useState<StructuredMetadata | null>(null);
  const [lastEditResult, setLastEditResult] = useState<MetadataEditResponse | null>(null);
  const [historyOfUpdates, setHistoryOfUpdates] = useState<
    Array<{ field: string; value: unknown; mappedTags: string[] }>
  >([]);

  // Accordion states
  const [openSections, setOpenSections] = useState({
    content: true,
    author: true,
    xmp: true,
    technical: false,
  });

  // Inline editing state
  const [editingFields, setEditingFields] = useState<Set<FieldId>>(new Set());
  const [draft, setDraft] = useState<DraftFields>(EMPTY_DRAFT);

  // Technical EXIF / GPS + Raw filter state
  const [cameraMake, setCameraMake] = useState('');
  const [cameraModel, setCameraModel] = useState('');
  const [lensModel, setLensModel] = useState('');
  const [dateTaken, setDateTaken] = useState('');
  const [gpsLat, setGpsLat] = useState('');
  const [gpsLon, setGpsLon] = useState('');
  const [orientation, setOrientation] = useState('');
  const [rawFilter, setRawFilter] = useState('');

  const syncTechnicalInputs = (m: StructuredMetadata) => {
    setCameraMake(toInputString(m.exif.cameraMake));
    setCameraModel(toInputString(m.exif.cameraModel));
    setLensModel(toInputString(m.exif.lensModel));
    setDateTaken(toInputString(m.exif.dateTaken));
    setGpsLat(toInputString(m.exif.gpsLatitude));
    setGpsLon(toInputString(m.exif.gpsLongitude));
    setOrientation(toInputString(m.raw.Orientation));
  };

  useEffect(() => {
    if (!activeFile) {
      setWorkingBlob(null);
      setWorkingFilename('');
      setOriginalMetadata(null);
      setMetadata(null);
      setLastEditResult(null);
      setHistoryOfUpdates([]);
      setEditingFields(new Set());
      setDraft(EMPTY_DRAFT);
      return;
    }

    let cancelled = false;
    const inspectInitial = async () => {
      setLoading(true);
      setError(null);
      setLastEditResult(null);
      setHistoryOfUpdates([]);
      setEditingFields(new Set());
      setWorkingBlob(activeFile.file);
      setWorkingFilename(activeFile.name);

      try {
        const form = new FormData();
        form.append('file', activeFile.file);
        const data = await postFormDataForJson<StructuredMetadata>('/api/metadata/read', form);
        if (!cancelled) {
          setOriginalMetadata(data);
          setMetadata(data);
          setDraft(metadataToDraft(data));
          syncTechnicalInputs(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to inspect metadata.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void inspectInitial();
    return () => {
      cancelled = true;
    };
  }, [activeFile?.id]);

  const currentVerifiedDraft = useMemo(
    () => (metadata ? metadataToDraft(metadata) : EMPTY_DRAFT),
    [metadata],
  );

  const dirtyFields = useMemo(() => {
    const dirty: FieldId[] = [];
    if (!metadata) return dirty;
    for (const key of Object.keys(draft) as FieldId[]) {
      if (key === 'xmpPanel.rating') {
        if (draft[key] !== currentVerifiedDraft[key]) dirty.push(key);
      } else if (key === 'content.keywords') {
        const dList = draft[key]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .join(',');
        const cList = currentVerifiedDraft[key]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .join(',');
        if (dList !== cList) dirty.push(key);
      } else if (draft[key] !== currentVerifiedDraft[key]) {
        dirty.push(key);
      }
    }
    return dirty;
  }, [draft, currentVerifiedDraft, metadata]);

  const buildPayloadForFieldIds = (fieldIds: FieldId[]): Record<string, any> => {
    const payload: Record<string, any> = {};
    const ensureSection = (sec: 'content' | 'authorCopyright' | 'xmpPanel') => {
      if (!payload[sec]) payload[sec] = {};
      return payload[sec];
    };

    for (const id of fieldIds) {
      if (id === 'content.description') {
        ensureSection('content').description = draft[id].trim() ? draft[id] : '';
      } else if (id === 'content.title') {
        ensureSection('content').title = draft[id].trim();
      } else if (id === 'content.keywords') {
        ensureSection('content').keywords = draft[id]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (id === 'content.documentName') {
        ensureSection('content').documentName = draft[id].trim();
      } else if (id === 'content.userComment') {
        ensureSection('content').userComment = draft[id].trim() ? draft[id] : '';
      } else if (id === 'authorCopyright.artist') {
        ensureSection('authorCopyright').artist = draft[id].trim();
      } else if (id === 'authorCopyright.copyright') {
        ensureSection('authorCopyright').copyright = draft[id].trim();
      } else if (id === 'authorCopyright.creator') {
        ensureSection('authorCopyright').creator = draft[id].trim();
      } else if (id === 'authorCopyright.usageTerms') {
        ensureSection('authorCopyright').usageTerms = draft[id].trim();
      } else if (id === 'xmpPanel.creatorTool') {
        ensureSection('xmpPanel').creatorTool = draft[id].trim();
      } else if (id === 'xmpPanel.rating') {
        ensureSection('xmpPanel').rating = draft[id];
      } else if (id === 'xmpPanel.label') {
        ensureSection('xmpPanel').label = draft[id].trim();
      }
    }
    return payload;
  };

  const dirtyTechnicalExif = useMemo(() => {
    const exifPayload: Record<string, unknown> = {};
    if (!metadata) return exifPayload;
    if (cameraMake !== toInputString(metadata.exif.cameraMake)) exifPayload.cameraMake = cameraMake.trim();
    if (cameraModel !== toInputString(metadata.exif.cameraModel)) exifPayload.cameraModel = cameraModel.trim();
    if (lensModel !== toInputString(metadata.exif.lensModel)) exifPayload.lensModel = lensModel.trim();
    if (dateTaken !== toInputString(metadata.exif.dateTaken)) exifPayload.dateTaken = dateTaken.trim();
    if (gpsLat.trim() && gpsLat !== toInputString(metadata.exif.gpsLatitude)) {
      exifPayload.gpsLatitude = Number(gpsLat.trim());
    }
    if (gpsLon.trim() && gpsLon !== toInputString(metadata.exif.gpsLongitude)) {
      exifPayload.gpsLongitude = Number(gpsLon.trim());
    }
    if (
      orientation.trim() &&
      /^[1-8]$/.test(orientation.trim()) &&
      orientation !== toInputString(metadata.raw.Orientation)
    ) {
      exifPayload.orientation = Number(orientation.trim());
    }
    return exifPayload;
  }, [metadata, cameraMake, cameraModel, lensModel, dateTaken, gpsLat, gpsLon, orientation]);

  const dirtyTechnicalCount = Object.keys(dirtyTechnicalExif).length;

  const commitMetadataWrite = async (
    payload: Record<string, any>,
    closingIds: FieldId[] = [],
    label = 'all',
  ) => {
    if (!activeFile) return;
    const sourceBlob = workingBlob ?? activeFile.file;
    setSavingField(label);
    setError(null);

    try {
      const form = new FormData();
      form.append('file', sourceBlob, activeFile.name);
      form.append('metadata', JSON.stringify(payload));

      const res = await postFormDataForJson<MetadataEditResponse>('/api/metadata/edit', form);
      const nextBlob = base64ToBlob(res.imageBase64, res.mimeType);

      setWorkingBlob(nextBlob);
      setWorkingFilename(res.filename);
      setMetadata(res.metadata);
      setLastEditResult(res);
      setHistoryOfUpdates((prev) => {
        const byField = new Map(prev.map((p) => [p.field, p]));
        for (const u of res.updatedFields) byField.set(u.field, u);
        return Array.from(byField.values());
      });

      const freshDraft = metadataToDraft(res.metadata);
      setDraft(freshDraft);
      syncTechnicalInputs(res.metadata);

      if (closingIds.length > 0) {
        setEditingFields((prev) => {
          const next = new Set(prev);
          for (const id of closingIds) next.delete(id);
          return next;
        });
      } else {
        setEditingFields(new Set());
      }

      recordOperation({
        tool: 'Metadata Editor',
        filename: res.filename,
        originalSize: activeFile.size,
        outputSize: res.outputSize,
        percentSaved: 0,
        engine: 'server',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save metadata changes.');
    } finally {
      setSavingField(null);
    }
  };

  const handleEditAll = () => {
    setOpenSections((s) => ({ ...s, content: true, author: true, xmp: true }));
    setEditingFields(new Set(ALL_FIELD_IDS));
  };

  const handleCloseEditorRows = () => {
    setEditingFields(new Set());
  };

  const handleSaveFinal = async () => {
    if (dirtyFields.length === 0 && dirtyTechnicalCount === 0) {
      setEditingFields(new Set());
      return;
    }
    const payload = buildPayloadForFieldIds(dirtyFields);
    if (dirtyTechnicalCount > 0) {
      payload.exif = dirtyTechnicalExif;
    }
    await commitMetadataWrite(payload, ALL_FIELD_IDS, 'all');
  };

  const handleCancelAllEdits = () => {
    setDraft(currentVerifiedDraft);
    if (metadata) syncTechnicalInputs(metadata);
    setEditingFields(new Set());
    setError(null);
  };

  const handleCloseSingleField = (id: FieldId) => {
    setEditingFields((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleResetSingleField = (id: FieldId) => {
    const origDraft = originalMetadata ? metadataToDraft(originalMetadata) : EMPTY_DRAFT;
    setDraft((prev) => ({ ...prev, [id]: origDraft[id] }));
  };

  const handleClearSingleField = (id: FieldId) => {
    setDraft((prev) => ({
      ...prev,
      [id]: id === 'xmpPanel.rating' ? null : '',
    }));
  };

  const handleRestoreOriginalImage = () => {
    if (!activeFile || !originalMetadata) return;
    setWorkingBlob(activeFile.file);
    setWorkingFilename(activeFile.name);
    setMetadata(originalMetadata);
    setDraft(metadataToDraft(originalMetadata));
    syncTechnicalInputs(originalMetadata);
    setEditingFields(new Set());
    setLastEditResult(null);
    setHistoryOfUpdates([]);
    setError(null);
  };

  const handleDownloadUpdatedImage = () => {
    if (!workingBlob || !activeFile) return;
    const outName = workingFilename || activeFile.name;
    downloadBlob(workingBlob, outName);
  };

  const handleDownloadMetadataReport = () => {
    if (!metadata || !activeFile) return;
    const report = {
      generatedAt: new Date().toISOString(),
      sourceFilename: activeFile.name,
      currentFilename: workingFilename || activeFile.name,
      format: metadata.format,
      dimensions: metadata.dimensions,
      fileSize: metadata.fileSize,
      formatNotes: metadata.formatNotes,
      standardMappings: {
        content: {
          description: 'IPTC Caption-Abstract / XMP Description',
          title: 'IPTC ObjectName / XMP Title',
          keywords: 'IPTC Keywords / XMP Subject',
          documentName: 'EXIF DocumentName / XMP DocumentID',
          userComment: 'EXIF UserComment / XMP UserComment',
        },
        authorCopyright: {
          artist: 'EXIF Artist',
          copyright: 'EXIF Copyright / IPTC CopyrightNotice / XMP Rights',
          creator: 'XMP Creator / IPTC By-line',
          usageTerms: 'XMP UsageTerms',
        },
        xmp: {
          creatorTool: 'XMP CreatorTool',
          rating: 'XMP Rating (0-5)',
          label: 'XMP Label',
        },
      },
      verifiedMetadata: {
        content: metadata.content,
        authorCopyright: metadata.authorCopyright,
        xmp: metadata.xmpPanel,
        exif: metadata.exif,
      },
      sessionVerifiedUpdates: historyOfUpdates,
      rawTags: metadata.raw,
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `${sanitizeBaseFilename(activeFile.name)}-metadata-report.json`);
  };

  const openInlineEditor = (id: FieldId) => {
    setEditingFields((prev) => new Set(prev).add(id));
  };

  const renderStandardRow = (opts: {
    id: FieldId;
    label: string;
    standardHint: string;
    type?: 'text' | 'textarea' | 'keywords' | 'label';
    placeholder?: string;
  }) => {
    const isEditing = editingFields.has(opts.id);
    const currentValue = currentVerifiedDraft[opts.id] as string;
    const draftValue = draft[opts.id] as string;
    const isDirty =
      opts.id === 'content.keywords'
        ? draftValue
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .join(',') !==
          currentValue
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .join(',')
        : draftValue !== currentValue;
    const displayKeywords = draftValue
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    return (
      <div
        key={opts.id}
        className="grid grid-cols-1 items-start gap-2 px-5 py-3 text-xs sm:grid-cols-[185px_1fr_auto] sm:gap-4"
      >
        {/* LEFT: Field Name */}
        <div className="pt-1">
          <div className="flex items-center gap-1.5">
            <p className="font-medium text-text-primary">{opts.label}</p>
            {isDirty && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                Edited
              </span>
            )}
          </div>
          <p className="text-[10px] text-text-muted">{opts.standardHint}</p>
        </div>

        {/* CENTER: Existing/Draft Value or Inline Input */}
        <div className="min-w-0">
          {!isEditing ? (
            <div
              onClick={() => openInlineEditor(opts.id)}
              className="group -mx-2 cursor-pointer rounded-md px-2 py-1 transition-colors hover:bg-bg-secondary/80"
            >
              {opts.type === 'keywords' && displayKeywords.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {displayKeywords.map((kw, idx) => (
                    <Badge key={`${kw}-${idx}`} variant="accent" className="font-normal">
                      {kw}
                    </Badge>
                  ))}
                </div>
              ) : draftValue ? (
                <p className="whitespace-pre-wrap break-words text-sm text-text-primary">
                  {draftValue}
                </p>
              ) : (
                <span className="text-sm text-text-muted">—</span>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {opts.type === 'textarea' ? (
                <textarea
                  rows={2}
                  value={draftValue}
                  onChange={(e) => setDraft((prev) => ({ ...prev, [opts.id]: e.target.value }))}
                  placeholder={opts.placeholder}
                  className="w-full rounded-lg border border-border-strong bg-bg-primary p-2.5 text-sm text-text-primary focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                />
              ) : (
                <input
                  type="text"
                  value={draftValue}
                  onChange={(e) => setDraft((prev) => ({ ...prev, [opts.id]: e.target.value }))}
                  placeholder={opts.placeholder}
                  className="h-9 w-full rounded-lg border border-border-strong bg-bg-primary px-3 text-sm text-text-primary focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                />
              )}

              {opts.type === 'keywords' && (
                <p className="text-[11px] text-text-muted">
                  Separate multiple tags with commas (e.g. architecture, sunset, editorial).
                </p>
              )}

              {opts.type === 'label' && (
                <div className="flex flex-wrap gap-1">
                  {LABEL_SUGGESTIONS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, [opts.id]: preset }))}
                      className={cn(
                        'rounded border px-2 py-0.5 text-[11px] transition-colors',
                        draftValue === preset
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-border-subtle bg-bg-secondary text-text-secondary hover:border-border-strong',
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-muted">
                <button
                  type="button"
                  onClick={() => handleResetSingleField(opts.id)}
                  className="inline-flex items-center gap-1 hover:text-text-primary"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Field
                </button>
                {draftValue !== '' && (
                  <button
                    type="button"
                    onClick={() => handleClearSingleField(opts.id)}
                    className="hover:text-red-600"
                  >
                    Clear value
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: Pencil Edit or Collapse Row */}
        <div className="flex items-center justify-end">
          {!isEditing ? (
            <button
              type="button"
              onClick={() => openInlineEditor(opts.id)}
              aria-label={`Edit ${opts.label}`}
              title={`Edit ${opts.label}`}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-text-muted transition-colors hover:border-border-subtle hover:bg-bg-secondary hover:text-text-primary"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleCloseSingleField(opts.id)}
              aria-label={`Collapse ${opts.label}`}
              title="Collapse field editor"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-text-muted transition-colors hover:border-border-subtle hover:bg-bg-secondary hover:text-text-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderRatingRow = () => {
    const id: FieldId = 'xmpPanel.rating';
    const isEditing = editingFields.has(id);
    const currentRating = metadata?.xmpPanel.rating ?? null;
    const draftRating = draft['xmpPanel.rating'];
    const isDirty = draftRating !== currentRating;

    return (
      <div className="grid grid-cols-1 items-start gap-2 px-5 py-3 text-xs sm:grid-cols-[185px_1fr_auto] sm:gap-4">
        <div className="pt-1">
          <div className="flex items-center gap-1.5">
            <p className="font-medium text-text-primary">Rating</p>
            {isDirty && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                Edited
              </span>
            )}
          </div>
          <p className="text-[10px] text-text-muted">XMP Rating (0–5)</p>
        </div>

        <div className="min-w-0">
          {!isEditing ? (
            <div
              onClick={() => openInlineEditor(id)}
              className="-mx-2 flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 hover:bg-bg-secondary/80"
            >
              {draftRating === null ? (
                <span className="text-sm text-text-muted">—</span>
              ) : (
                <>
                  <div className="flex items-center gap-0.5" aria-label={`Rating ${draftRating} of 5`}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={cn(
                          'h-4 w-4',
                          star <= draftRating
                            ? 'fill-amber-400 text-amber-500'
                            : 'text-border-strong',
                        )}
                      />
                    ))}
                  </div>
                  <span className="font-mono text-xs text-text-secondary">
                    {draftRating === 0 ? '0 (Unrated)' : `${draftRating} / 5`}
                  </span>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-lg border border-border-strong bg-bg-primary px-2.5 py-1.5">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = (draftRating ?? 0) >= star;
                    return (
                      <button
                        key={star}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            'xmpPanel.rating': star,
                          }))
                        }
                        aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                        className="p-0.5 transition-transform hover:scale-110"
                      >
                        <Star
                          className={cn(
                            'h-5 w-5',
                            active ? 'fill-amber-400 text-amber-500' : 'text-border-strong',
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, 'xmpPanel.rating': 0 }))}
                  className={cn(
                    'rounded-lg border px-2.5 py-1.5 text-xs font-medium',
                    draftRating === 0
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-border-subtle bg-bg-secondary text-text-secondary',
                  )}
                >
                  0 · Unrated
                </button>
                <span className="font-mono text-xs text-text-muted">
                  {draftRating === null
                    ? 'Not set'
                    : draftRating === 0
                      ? '0 (Unrated)'
                      : `${draftRating} star${draftRating > 1 ? 's' : ''}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-muted">
                <button
                  type="button"
                  onClick={() => handleResetSingleField(id)}
                  className="inline-flex items-center gap-1 hover:text-text-primary"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Field
                </button>
                {draftRating !== null && (
                  <button
                    type="button"
                    onClick={() => handleClearSingleField(id)}
                    className="hover:text-red-600"
                  >
                    Remove tag
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end">
          {!isEditing ? (
            <button
              type="button"
              onClick={() => openInlineEditor(id)}
              aria-label="Edit Rating"
              title="Edit Rating"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-text-muted transition-colors hover:border-border-subtle hover:bg-bg-secondary hover:text-text-primary"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleCloseSingleField(id)}
              aria-label="Collapse Rating"
              title="Collapse field editor"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-text-muted transition-colors hover:border-border-subtle hover:bg-bg-secondary hover:text-text-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const filteredRawEntries = metadata
    ? Object.entries(metadata.raw).filter(([k, v]) => {
        if (!rawFilter.trim()) return true;
        const needle = rawFilter.toLowerCase();
        return k.toLowerCase().includes(needle) || String(v).toLowerCase().includes(needle);
      })
    : [];

  const hasSavedEdits = historyOfUpdates.length > 0;
  const totalDirtyCount = dirtyFields.length + dirtyTechnicalCount;
  const hasPendingEdits = totalDirtyCount > 0 || editingFields.size > 0;
  const isEditingAll = editingFields.size === ALL_FIELD_IDS.length;

  return (
    <ToolWorkspaceShell
      title="Image Metadata Editor"
      description="Inspect and edit Content, Author & Copyright, XMP, and EXIF metadata with real ExifTool read-back verification."
      executionMode="Server · ExifTool"
      privacyNote="Metadata reading, writing, and post-save verification run ephemerally via ExifTool on temporary UUID files without altering image pixels. Your original image stays unchanged."
      seoHeading="Standards-Compliant Image Metadata Editing"
      seoParagraphs={[
        'PixelForge maps Content, Author & Copyright, and XMP properties to standard EXIF, IPTC (UTF-8), and XMP tags—such as XMP Description / IPTC Caption-Abstract, XMP Title / IPTC ObjectName, XMP Subject / IPTC Keywords, EXIF DocumentName / XMP DocumentID, EXIF UserComment, EXIF Artist, XMP Creator, XMP UsageTerms, XMP CreatorTool, XMP Rating, and XMP Label.',
        'Every edit preserves unrelated existing EXIF camera settings and ICC profiles, and immediately re-reads the generated image to confirm which tags persisted cleanly across JPEG, TIFF, PNG, WebP, and AVIF.',
      ]}
    >
      {!activeFile ? (
        <DropZone
          accept="image/jpeg,image/png,image/webp,image/avif,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.tif,.tiff"
          supportedLabel="JPG, JPEG, PNG, WebP, AVIF, TIFF"
          onFilesAccepted={async (accepted) => {
            const added = await addFiles(accepted);
            if (added[0]) setActiveFile(added[0].id);
          }}
          title="Drop an image to inspect or edit metadata"
          subtitle="Supports Content, Author & Copyright, XMP Rating/Label/CreatorTool, EXIF, and GPS tags."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Asset Summary & Format Support */}
          <Card className="lg:col-span-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Tag className="h-4 w-4 text-accent" />
                Image Summary
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="checkerboard-bg flex h-44 items-center justify-center overflow-hidden rounded-lg border border-border-subtle">
                <img
                  src={activeFile.previewUrl}
                  alt={activeFile.name}
                  className="max-h-full max-w-full object-contain"
                />
              </div>

              {loading && (
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                  <span>Reading EXIF / IPTC / XMP via ExifTool…</span>
                </div>
              )}

              {metadata && (
                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-text-muted">Format</span>
                    <span className="font-mono uppercase">{metadata.format}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-muted">Dimensions</span>
                    <span className="font-mono">
                      {metadata.dimensions.width}×{metadata.dimensions.height}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-muted">Current Size</span>
                    <span className="font-mono">{formatBytes(metadata.fileSize)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-muted">Total Tags</span>
                    <span className="font-mono">{metadata.summary.totalMetadataTags}</span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <Badge variant={metadata.summary.hasExif ? 'accent' : 'neutral'}>EXIF</Badge>
                    <Badge variant={metadata.summary.hasIptc ? 'accent' : 'neutral'}>IPTC</Badge>
                    <Badge variant={metadata.summary.hasXmp ? 'accent' : 'neutral'}>XMP</Badge>
                    <Badge variant={metadata.summary.hasGps ? 'warning' : 'neutral'}>
                      {metadata.summary.hasGps ? 'GPS Present' : 'No GPS'}
                    </Badge>
                  </div>

                  {metadata.formatNotes.length > 0 && (
                    <div className="flex items-start gap-2 rounded-lg border border-border-subtle bg-bg-secondary p-2.5 text-[11px] text-text-muted">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                      <span>{metadata.formatNotes[0]}</span>
                    </div>
                  )}
                </div>
              )}

              <DropZone
                compact
                accept="image/jpeg,image/png,image/webp,image/avif,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.tif,.tiff"
                onFilesAccepted={async (accepted) => {
                  const added = await addFiles(accepted);
                  if (added[0]) setActiveFile(added[0].id);
                }}
                title="Load different image"
                subtitle=""
              />
            </CardContent>
          </Card>

          {/* Right: 3 Accordion Sections + Controls */}
          <div className="space-y-4 lg:col-span-8">
            {/* Global Action Toolbar */}
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-2.5 p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  {!isEditingAll ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={handleEditAll}
                      disabled={loading || Boolean(savingField)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit All Fields
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleCloseEditorRows}
                      disabled={Boolean(savingField)}
                    >
                      Done Editing
                    </Button>
                  )}

                  <Button
                    size="sm"
                    onClick={() => void handleSaveFinal()}
                    disabled={totalDirtyCount === 0 || Boolean(savingField) || loading}
                  >
                    {savingField ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {totalDirtyCount > 0 ? `Save Changes (${totalDirtyCount})` : 'Save Changes'}
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleCancelAllEdits}
                    disabled={!hasPendingEdits || Boolean(savingField)}
                  >
                    Cancel
                  </Button>

                  {hasSavedEdits && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={handleRestoreOriginalImage}
                      disabled={Boolean(savingField)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore Original
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant={hasSavedEdits ? 'primary' : 'outline'}
                    onClick={handleDownloadUpdatedImage}
                    disabled={!workingBlob || loading}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Updated Image
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={handleDownloadMetadataReport}
                    disabled={!metadata || loading}
                  >
                    <FileJson className="h-3.5 w-3.5" />
                    Download Report
                  </Button>
                </div>
              </CardContent>
            </Card>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {lastEditResult && (
              <div
                className={cn(
                  'space-y-2 rounded-xl border p-3.5 text-xs',
                  lastEditResult.verified
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-amber-500/30 bg-amber-500/10',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold">
                    {lastEditResult.verified ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                    )}
                    {lastEditResult.verified
                      ? `Verified ${lastEditResult.updatedFields.length} updated field(s) by re-reading output metadata.`
                      : `Partial verification: ${lastEditResult.updatedFields.length} persisted, ${lastEditResult.rejectedOrUnsupportedFields.length} unsupported or rejected.`}
                  </span>
                  <Button size="sm" variant="outline" onClick={handleDownloadUpdatedImage}>
                    <Download className="h-3.5 w-3.5" />
                    Download Updated Image
                  </Button>
                </div>

                {lastEditResult.rejectedOrUnsupportedFields.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-5 text-[11px] text-amber-800 dark:text-amber-200">
                    {lastEditResult.rejectedOrUnsupportedFields.map((r) => (
                      <li key={r.field}>
                        <strong>{r.field}:</strong> {r.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* 1. CONTENT SECTION */}
            <AccordionSection
              title="Content"
              subtitle="Description, title, keywords, document identification, and user comments"
              icon={FileText}
              open={openSections.content}
              onToggle={() => setOpenSections((s) => ({ ...s, content: !s.content }))}
              badgeText="5 fields"
            >
              {renderStandardRow({
                id: 'content.description',
                label: 'Description',
                standardHint: 'IPTC Caption-Abstract / XMP Description',
                type: 'textarea',
                placeholder: 'Enter descriptive caption or summary…',
              })}
              {renderStandardRow({
                id: 'content.title',
                label: 'Title',
                standardHint: 'IPTC ObjectName / XMP Title',
                type: 'text',
                placeholder: 'Enter image title…',
              })}
              {renderStandardRow({
                id: 'content.keywords',
                label: 'Keywords / Tags',
                standardHint: 'IPTC Keywords / XMP Subject',
                type: 'keywords',
                placeholder: 'architecture, studio, daylight',
              })}
              {renderStandardRow({
                id: 'content.documentName',
                label: 'Document Name',
                standardHint: 'EXIF DocumentName / XMP DocumentID',
                type: 'text',
                placeholder: 'e.g. hero-banner-2026-v1',
              })}
              {renderStandardRow({
                id: 'content.userComment',
                label: 'User Comment',
                standardHint: 'EXIF UserComment / XMP UserComment',
                type: 'textarea',
                placeholder: 'Add production notes or comments…',
              })}
            </AccordionSection>

            {/* 2. AUTHOR & COPYRIGHT SECTION */}
            <AccordionSection
              title="Author & Copyright"
              subtitle="Artist attribution, copyright notice, creator, and usage terms"
              icon={Copyright}
              open={openSections.author}
              onToggle={() => setOpenSections((s) => ({ ...s, author: !s.author }))}
              badgeText="4 fields"
            >
              {renderStandardRow({
                id: 'authorCopyright.artist',
                label: 'Artist',
                standardHint: 'EXIF Artist',
                type: 'text',
                placeholder: 'Photographer or artist name',
              })}
              {renderStandardRow({
                id: 'authorCopyright.copyright',
                label: 'Copyright',
                standardHint: 'EXIF Copyright / IPTC CopyrightNotice / XMP Rights',
                type: 'text',
                placeholder: '© 2026 Studio Name. All rights reserved.',
              })}
              {renderStandardRow({
                id: 'authorCopyright.creator',
                label: 'Creator',
                standardHint: 'XMP Creator / IPTC By-line',
                type: 'text',
                placeholder: 'Creator person or organization',
              })}
              {renderStandardRow({
                id: 'authorCopyright.usageTerms',
                label: 'Usage Terms',
                standardHint: 'XMP UsageTerms',
                type: 'textarea',
                placeholder: 'e.g. CC BY 4.0 or Commercial web license only',
              })}
            </AccordionSection>

            {/* 3. XMP SECTION */}
            <AccordionSection
              title="XMP"
              subtitle="Creator tool software, star rating (0–5), and editorial label"
              icon={Code2}
              open={openSections.xmp}
              onToggle={() => setOpenSections((s) => ({ ...s, xmp: !s.xmp }))}
              badgeText="3 fields"
            >
              {renderStandardRow({
                id: 'xmpPanel.creatorTool',
                label: 'Creator Tool',
                standardHint: 'XMP CreatorTool',
                type: 'text',
                placeholder: 'e.g. PixelForge, Lightroom Classic, Figma',
              })}
              {renderRatingRow()}
              {renderStandardRow({
                id: 'xmpPanel.label',
                label: 'Label',
                standardHint: 'XMP Label',
                type: 'label',
                placeholder: 'e.g. Approved, Red, Select',
              })}
            </AccordionSection>

            {/* 4. Camera, EXIF, GPS & All Raw Tags */}
            <AccordionSection
              title="Camera EXIF, GPS & All Tags"
              subtitle="Inspect technical exposure data, edit GPS/camera fields, or search every embedded tag"
              icon={Camera}
              open={openSections.technical}
              onToggle={() => setOpenSections((s) => ({ ...s, technical: !s.technical }))}
              badgeText={metadata ? `${Object.keys(metadata.raw).length} tags` : undefined}
            >
              <div className="space-y-4 p-5 text-xs">
                {metadata && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-border-subtle bg-bg-secondary/50 p-3 sm:grid-cols-4">
                    <div>
                      <span className="text-[11px] text-text-muted">Exposure</span>
                      <p className="font-mono">{toInputString(metadata.exif.exposureTime) || '—'}</p>
                    </div>
                    <div>
                      <span className="text-[11px] text-text-muted">Aperture</span>
                      <p className="font-mono">{toInputString(metadata.exif.aperture) || '—'}</p>
                    </div>
                    <div>
                      <span className="text-[11px] text-text-muted">ISO</span>
                      <p className="font-mono">{toInputString(metadata.exif.iso) || '—'}</p>
                    </div>
                    <div>
                      <span className="text-[11px] text-text-muted">Focal Length</span>
                      <p className="font-mono">{toInputString(metadata.exif.focalLength) || '—'}</p>
                    </div>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="font-medium text-text-secondary">Camera Make</span>
                    <input
                      value={cameraMake}
                      onChange={(e) => setCameraMake(e.target.value)}
                      className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-text-secondary">Camera Model</span>
                    <input
                      value={cameraModel}
                      onChange={(e) => setCameraModel(e.target.value)}
                      className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-text-secondary">Lens Model</span>
                    <input
                      value={lensModel}
                      onChange={(e) => setLensModel(e.target.value)}
                      className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-text-secondary">Date Taken</span>
                    <input
                      value={dateTaken}
                      onChange={(e) => setDateTaken(e.target.value)}
                      placeholder="YYYY:MM:DD HH:MM:SS"
                      className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-text-secondary">GPS Latitude</span>
                    <input
                      value={gpsLat}
                      onChange={(e) => setGpsLat(e.target.value)}
                      className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-text-secondary">GPS Longitude</span>
                    <input
                      value={gpsLon}
                      onChange={(e) => setGpsLon(e.target.value)}
                      className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 font-mono"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-medium text-text-secondary">Orientation (1–8)</span>
                    <input
                      value={orientation}
                      onChange={(e) => setOrientation(e.target.value)}
                      className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 font-mono"
                    />
                  </label>
                </div>

                <div className="space-y-2 border-t border-border-subtle pt-4">
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-text-muted" />
                    <input
                      value={rawFilter}
                      onChange={(e) => setRawFilter(e.target.value)}
                      placeholder="Filter all embedded metadata keys or values…"
                      className="h-8 w-full rounded-lg border border-border-subtle bg-bg-primary pl-8 pr-3 text-xs"
                    />
                  </div>
                  <div className="max-h-64 overflow-auto rounded-lg border border-border-subtle">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-bg-secondary text-[11px] text-text-muted">
                        <tr>
                          <th className="px-3 py-1.5 font-medium">Tag</th>
                          <th className="px-3 py-1.5 font-medium">Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle">
                        {filteredRawEntries.map(([key, val]) => (
                          <tr key={key}>
                            <td className="px-3 py-1.5 font-mono text-[11px] font-medium text-text-primary">
                              {key}
                            </td>
                            <td className="break-all px-3 py-1.5 font-mono text-[11px] text-text-muted">
                              {Array.isArray(val) ? val.join(', ') : String(val)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </AccordionSection>

            {/* Bottom Final Save Bar */}
            <Card className="border-border-strong bg-bg-secondary/60">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="text-xs text-text-secondary">
                  {totalDirtyCount > 0 ? (
                    <span className="font-medium text-amber-700 dark:text-amber-300">
                      {totalDirtyCount} unsaved field change{totalDirtyCount > 1 ? 's' : ''} ready to write.
                    </span>
                  ) : hasSavedEdits ? (
                    <span className="font-medium text-emerald-700 dark:text-emerald-300">
                      All changes verified and ready for download.
                    </span>
                  ) : (
                    <span>Click Edit All Fields or any pencil icon, edit values, then save once.</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isEditingAll && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleEditAll}
                      disabled={loading || Boolean(savingField)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleCancelAllEdits}
                    disabled={!hasPendingEdits || Boolean(savingField)}
                  >
                    Cancel Changes
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void handleSaveFinal()}
                    disabled={totalDirtyCount === 0 || Boolean(savingField) || loading}
                  >
                    {savingField ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {totalDirtyCount > 0 ? `Save Changes (${totalDirtyCount})` : 'Save Changes'}
                  </Button>
                  {hasSavedEdits && (
                    <Button size="sm" variant="secondary" onClick={handleDownloadUpdatedImage}>
                      <Download className="h-3.5 w-3.5" />
                      Download Updated Image
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </ToolWorkspaceShell>
  );
}
