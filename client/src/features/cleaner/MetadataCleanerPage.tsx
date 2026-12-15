import { useState } from 'react';
import JSZip from 'jszip';
import { Archive, CheckCircle2, Download, Eraser, Loader2, ShieldCheck } from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Switch } from '@/components/ui/Controls';
import { usePageSeo } from '@/hooks/usePageSeo';
import { postFormDataForJson } from '@/services/apiClient';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { StructuredMetadata } from '@/types';
import { base64ToBlob, downloadBlob, formatBytes } from '@/utils/format';

interface CleanApiResponse {
  filename: string;
  mimeType: string;
  originalSize: number;
  outputSize: number;
  dimensionsPreserved: boolean;
  pixelsModified: boolean;
  before: StructuredMetadata;
  after: StructuredMetadata;
  removedFields: string[];
  remainingFields: string[];
  imageBase64: string;
}

export function MetadataCleanerPage() {
  usePageSeo({
    title: 'Image Metadata Cleaner — Remove EXIF, GPS, Camera & Personal Info',
    description:
      'Losslessly strip EXIF, GPS coordinates, camera details, IPTC, and XMP metadata from single or bulk images without re-encoding pixels.',
    path: '/image-metadata-cleaner',
  });

  const { files, addFiles, recordOperation } = useWorkspaceStore();

  const [removeAll, setRemoveAll] = useState(true);
  const [removeExif, setRemoveExif] = useState(true);
  const [removeIptc, setRemoveIptc] = useState(true);
  const [removeXmp, setRemoveXmp] = useState(true);
  const [removeGps, setRemoveGps] = useState(true);
  const [removeCamera, setRemoveCamera] = useState(true);
  const [removePersonal, setRemovePersonal] = useState(true);
  const [preserveColorProfile, setPreserveColorProfile] = useState(true);
  const [preserveOrientation, setPreserveOrientation] = useState(true);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reports, setReports] = useState<CleanApiResponse[]>([]);

  const handleCleanAll = async () => {
    if (files.length === 0) return;
    setProcessing(true);
    setError(null);
    setReports([]);

    try {
      const out: CleanApiResponse[] = [];
      for (const item of files) {
        const form = new FormData();
        form.append('file', item.file);
        form.append('removeAll', String(removeAll));
        form.append('removeExif', String(removeExif));
        form.append('removeIptc', String(removeIptc));
        form.append('removeXmp', String(removeXmp));
        form.append('removeGps', String(removeGps));
        form.append('removeCamera', String(removeCamera));
        form.append('removePersonal', String(removePersonal));
        form.append('preserveColorProfile', String(preserveColorProfile));
        form.append('preserveOrientation', String(preserveOrientation));

        const res = await postFormDataForJson<CleanApiResponse>('/api/metadata/clean', form);
        out.push(res);

        recordOperation({
          tool: 'Metadata Cleaner',
          filename: res.filename,
          originalSize: res.originalSize,
          outputSize: res.outputSize,
          percentSaved: Number(
            (((res.originalSize - res.outputSize) / res.originalSize) * 100).toFixed(2),
          ),
          engine: 'server',
        });
      }
      setReports(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Metadata cleaning failed.');
    } finally {
      setProcessing(false);
    }
  };

  const downloadZip = async () => {
    const zip = new JSZip();
    for (const r of reports) {
      zip.file(r.filename, base64ToBlob(r.imageBase64, r.mimeType));
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, 'pixelforge-cleaned-images.zip');
  };

  return (
    <ToolWorkspaceShell
      title="Image Metadata Cleaner"
      description="Strip GPS coordinates, camera serial/EXIF details, IPTC, and XMP data losslessly while preserving original image pixels and dimensions."
      executionMode="Server · ExifTool"
      privacyNote="Metadata stripping runs ephemerally using ExifTool without decoding or degrading image pixels. Every output is re-inspected to verify removal."
    >
      <div className="space-y-6">
        <DropZone
          multiple
          compact={files.length > 0}
          accept="image/jpeg,image/png,image/webp,image/avif,image/tiff,image/gif,.jpg,.jpeg,.png,.webp,.avif,.tif,.tiff,.gif"
          supportedLabel="JPG, PNG, WebP, AVIF, TIFF, GIF"
          onFilesAccepted={async (accepted) => {
            await addFiles(accepted);
          }}
          title={
            files.length > 0
              ? 'Add more images for bulk metadata cleaning'
              : 'Drop image(s) to scrub private metadata'
          }
          subtitle="Supports single and multi-file cleaning with before-and-after verification reports."
        />

        {files.length > 0 && (
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-4">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Eraser className="h-4 w-4 text-accent" />
                  Cleaning Rules
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-secondary p-3">
                  <div>
                    <p className="font-semibold text-text-primary">Remove all metadata</p>
                    <p className="text-[11px] text-text-muted">Strip EXIF, IPTC, XMP, and GPS</p>
                  </div>
                  <Switch checked={removeAll} onCheckedChange={setRemoveAll} />
                </div>

                {!removeAll && (
                  <div className="space-y-2.5 rounded-lg border border-border-subtle p-3">
                    <div className="flex items-center justify-between">
                      <span>Remove EXIF</span>
                      <Switch checked={removeExif} onCheckedChange={setRemoveExif} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Remove IPTC</span>
                      <Switch checked={removeIptc} onCheckedChange={setRemoveIptc} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Remove XMP</span>
                      <Switch checked={removeXmp} onCheckedChange={setRemoveXmp} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Remove GPS coordinates</span>
                      <Switch checked={removeGps} onCheckedChange={setRemoveGps} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Remove camera details</span>
                      <Switch checked={removeCamera} onCheckedChange={setRemoveCamera} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Remove personal/author info</span>
                      <Switch checked={removePersonal} onCheckedChange={setRemovePersonal} />
                    </div>
                  </div>
                )}

                <div className="space-y-2.5 border-t border-border-subtle pt-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium text-text-primary">Preserve color profile (ICC)</p>
                      <p className="text-[11px] text-text-muted">Keeps accurate visual colors</p>
                    </div>
                    <Switch
                      checked={preserveColorProfile}
                      onCheckedChange={setPreserveColorProfile}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium text-text-primary">Preserve orientation</p>
                      <p className="text-[11px] text-text-muted">Prevents sideways rotation</p>
                    </div>
                    <Switch
                      checked={preserveOrientation}
                      onCheckedChange={setPreserveOrientation}
                    />
                  </div>
                </div>

                {error && (
                  <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-700">
                    {error}
                  </p>
                )}

                <Button className="w-full" onClick={handleCleanAll} disabled={processing}>
                  {processing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Cleaning {files.length} file{files.length > 1 ? 's' : ''}…
                    </>
                  ) : (
                    `Clean ${files.length} Image${files.length > 1 ? 's' : ''}`
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card className="lg:col-span-8">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Verification Report</CardTitle>
                {reports.length > 1 && (
                  <Button size="sm" onClick={downloadZip}>
                    <Archive className="h-3.5 w-3.5" />
                    Download Cleaned ZIP
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                {reports.length === 0 ? (
                  <p className="py-8 text-center text-xs text-text-muted">
                    Select your privacy rules and click &ldquo;Clean&rdquo; to inspect removed and
                    remaining metadata tags.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {reports.map((rep) => (
                      <div
                        key={rep.filename}
                        className="space-y-3 rounded-xl border border-border-subtle bg-bg-secondary/35 p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            <span className="font-semibold text-text-primary">{rep.filename}</span>
                            <Badge variant="success">
                              <ShieldCheck className="h-3 w-3" />
                              Pixels untouched · {rep.after.dimensions.width}×
                              {rep.after.dimensions.height}
                            </Badge>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              downloadBlob(base64ToBlob(rep.imageBase64, rep.mimeType), rep.filename)
                            }
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download ({formatBytes(rep.outputSize)})
                          </Button>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="rounded-lg border border-border-subtle bg-bg-primary p-3">
                            <p className="font-semibold text-text-primary">Before Cleaning</p>
                            <ul className="mt-1.5 space-y-1 text-[11px] text-text-muted">
                              <li>
                                EXIF: {rep.before.summary.hasExif ? 'Present' : 'None'} · GPS:{' '}
                                {rep.before.summary.hasGps ? 'Present' : 'None'}
                              </li>
                              <li>
                                Camera: {rep.before.summary.hasCameraInfo ? 'Present' : 'None'} ·
                                IPTC: {rep.before.summary.hasIptc ? 'Present' : 'None'} · XMP:{' '}
                                {rep.before.summary.hasXmp ? 'Present' : 'None'}
                              </li>
                              <li>
                                Total metadata tags: {rep.before.summary.totalMetadataTags} ·{' '}
                                {formatBytes(rep.originalSize)}
                              </li>
                            </ul>
                          </div>

                          <div className="rounded-lg border border-border-subtle bg-bg-primary p-3">
                            <p className="font-semibold text-text-primary">After Cleaning</p>
                            <ul className="mt-1.5 space-y-1 text-[11px] text-text-muted">
                              <li>
                                Removed tags: <strong>{rep.removedFields.length}</strong> ·
                                Remaining: <strong>{rep.remainingFields.length}</strong>
                              </li>
                              <li>
                                GPS remaining: {rep.after.summary.hasGps ? 'Yes' : 'No'} · Camera
                                remaining: {rep.after.summary.hasCameraInfo ? 'Yes' : 'No'}
                              </li>
                              <li>
                                Dimensions preserved: {rep.dimensionsPreserved ? 'Yes' : 'No'} ·{' '}
                                {formatBytes(rep.outputSize)}
                              </li>
                            </ul>
                          </div>
                        </div>

                        {rep.removedFields.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {rep.removedFields.slice(0, 18).map((tag) => (
                              <Badge key={tag} variant="neutral" className="font-mono text-[10px]">
                                -{tag}
                              </Badge>
                            ))}
                            {rep.removedFields.length > 18 && (
                              <Badge>+{rep.removedFields.length - 18} more removed</Badge>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </ToolWorkspaceShell>
  );
}
