import { useEffect, useState } from 'react';
import { AlertCircle, Check, Copy, Download, FileImage } from 'lucide-react';
import { DropZone } from '@/components/common/DropZone';
import { ToolWorkspaceShell } from '@/components/common/ToolWorkspaceShell';
import { Button, cn } from '@/components/ui/Button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { usePageSeo } from '@/hooks/usePageSeo';
import {
  copyText,
  detectMagicFormatInBrowser,
  downloadBlob,
  formatBytes,
  readImageDimensions,
  sanitizeBaseFilename,
} from '@/utils/format';

export function Base64ConverterPage() {
  usePageSeo({
    title: 'Base64 Image Converter — Image to Base64 & Base64 to Image',
    description:
      'Convert images to Base64 Data URIs or CSS strings, and decode Base64 strings back into validated downloadable images locally in your browser.',
    path: '/base64-converter',
  });

  const [direction, setDirection] = useState<'encode' | 'decode'>('encode');

  // Encode state
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [dataUri, setDataUri] = useState('');
  const [outputMode, setOutputMode] = useState<'datauri' | 'raw' | 'css'>('datauri');
  const [copied, setCopied] = useState(false);

  // Decode state
  const [base64Input, setBase64Input] = useState('');
  const [decodedUrl, setDecodedUrl] = useState<string | null>(null);
  const [decodedBlob, setDecodedBlob] = useState<Blob | null>(null);
  const [decodedMeta, setDecodedMeta] = useState<{
    format: string;
    size: number;
    width?: number;
    height?: number;
  } | null>(null);
  const [decodeError, setDecodeError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (decodedUrl) URL.revokeObjectURL(decodedUrl);
    };
  }, [decodedUrl]);

  const handleEncodeFile = async (file: File) => {
    setSourceFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      setDataUri(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.readAsDataURL(file);
  };

  const encodedText = !dataUri
    ? ''
    : outputMode === 'datauri'
      ? dataUri
      : outputMode === 'raw'
        ? (dataUri.split(',')[1] ?? dataUri)
        : `background-image: url('${dataUri}');`;

  const handleDecode = async () => {
    setDecodeError(null);
    if (decodedUrl) URL.revokeObjectURL(decodedUrl);
    setDecodedUrl(null);
    setDecodedBlob(null);
    setDecodedMeta(null);

    const trimmed = base64Input.trim();
    if (!trimmed) {
      setDecodeError('Paste a Base64 string or Data URI first.');
      return;
    }

    try {
      let declaredMime = '';
      let base64Part = trimmed;

      const dataMatch = trimmed.match(/^data:([^;]+);base64,([\s\S]+)$/i);
      if (dataMatch) {
        declaredMime = dataMatch[1].toLowerCase();
        base64Part = dataMatch[2];
      }

      const cleanBase64 = base64Part.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64) || cleanBase64.length % 4 !== 0) {
        throw new Error('Malformed Base64 string: invalid characters or padding.');
      }

      const bin = atob(cleanBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);

      const probeBlob = new Blob([bytes]);
      const detectedFmt = await detectMagicFormatInBrowser(probeBlob);
      if (!detectedFmt) {
        throw new Error('Decoded bytes do not match a valid image signature (PNG, JPEG, WebP, GIF, SVG, AVIF).');
      }

      const mime =
        detectedFmt === 'svg'
          ? 'image/svg+xml'
          : declaredMime.startsWith('image/')
            ? declaredMime
            : `image/${detectedFmt}`;
      const finalBlob = new Blob([bytes], { type: mime });
      const dims = await readImageDimensions(finalBlob);
      if (!dims && detectedFmt !== 'svg') {
        throw new Error('Image decoded with corrupted pixel frames.');
      }

      setDecodedBlob(finalBlob);
      setDecodedUrl(URL.createObjectURL(finalBlob));
      setDecodedMeta({
        format: detectedFmt,
        size: finalBlob.size,
        width: dims?.width,
        height: dims?.height,
      });
    } catch (err) {
      setDecodeError(err instanceof Error ? err.message : 'Unable to decode Base64 image.');
    }
  };

  return (
    <ToolWorkspaceShell
      title="Base64 Converter"
      description="Encode images to Data URI / Base64 strings or decode and validate Base64 back into downloadable image files."
      executionMode="Local · Browser"
      privacyNote="Base64 encoding and decoding run 100% locally in browser memory."
      showWorkspaceFiles={false}
    >
      <div className="space-y-6">
        <div className="inline-flex rounded-lg border border-border-subtle bg-bg-secondary p-1">
          <button
            type="button"
            onClick={() => setDirection('encode')}
            className={cn(
              'rounded-md px-4 py-1.5 text-xs font-medium transition-colors',
              direction === 'encode' ? 'bg-bg-primary text-text-primary shadow-xs' : 'text-text-muted',
            )}
          >
            Image → Base64
          </button>
          <button
            type="button"
            onClick={() => setDirection('decode')}
            className={cn(
              'rounded-md px-4 py-1.5 text-xs font-medium transition-colors',
              direction === 'decode' ? 'bg-bg-primary text-text-primary shadow-xs' : 'text-text-muted',
            )}
          >
            Base64 → Image
          </button>
        </div>

        {direction === 'encode' ? (
          <div className="space-y-4">
            <DropZone
              compact={Boolean(sourceFile)}
              onFilesAccepted={async (accepted) => {
                if (accepted[0]) await handleEncodeFile(accepted[0]);
              }}
              title="Drop an image to encode as Base64"
              subtitle="Supports PNG, JPEG, WebP, SVG, GIF, and AVIF."
            />

            {sourceFile && dataUri && (
              <Card>
                <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CardTitle>{sourceFile.name}</CardTitle>
                    <Badge>Raw: {formatBytes(sourceFile.size)}</Badge>
                    <Badge variant="accent">Encoded: {formatBytes(encodedText.length)}</Badge>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={outputMode}
                      onChange={(e) => setOutputMode(e.target.value as typeof outputMode)}
                      className="h-8 rounded-lg border border-border-subtle bg-bg-primary px-2.5 text-xs"
                    >
                      <option value="datauri">Data URI</option>
                      <option value="raw">Raw Base64</option>
                      <option value="css">CSS background-image</option>
                    </select>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        if (await copyText(encodedText)) {
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1200);
                        }
                      }}
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Copy
                    </Button>
                    <Button
                      size="sm"
                      onClick={() =>
                        downloadBlob(
                          new Blob([encodedText], { type: 'text/plain;charset=utf-8' }),
                          `${sanitizeBaseFilename(sourceFile.name)}-base64.txt`,
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download .txt
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <textarea
                    rows={8}
                    readOnly
                    value={encodedText}
                    className="w-full rounded-lg border border-border-subtle bg-bg-secondary p-3 font-mono text-[11px]"
                  />
                </CardContent>
              </Card>
            )}
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileImage className="h-4 w-4 text-accent" />
                  Paste Base64 or Data URI
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <textarea
                  rows={10}
                  value={base64Input}
                  onChange={(e) => setBase64Input(e.target.value)}
                  placeholder="data:image/png;base64,iVBORw0KGgo... or raw base64 string"
                  className="w-full rounded-lg border border-border-subtle bg-bg-primary p-3 font-mono text-xs"
                />
                {decodeError && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{decodeError}</span>
                  </div>
                )}
                <Button onClick={handleDecode}>Decode &amp; Preview Image</Button>
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Decoded Preview</CardTitle>
                {decodedBlob && decodedMeta && (
                  <Button
                    size="sm"
                    onClick={() =>
                      downloadBlob(
                        decodedBlob,
                        `decoded-image.${decodedMeta.format === 'jpeg' ? 'jpg' : decodedMeta.format}`,
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="checkerboard-bg flex h-64 items-center justify-center rounded-lg border border-border-subtle p-3">
                  {decodedUrl ? (
                    <img
                      src={decodedUrl}
                      alt="Decoded Base64 preview"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-text-muted">Preview will appear here</span>
                  )}
                </div>
                {decodedMeta && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    <Badge variant="success">{decodedMeta.format.toUpperCase()}</Badge>
                    <Badge>{formatBytes(decodedMeta.size)}</Badge>
                    {decodedMeta.width && decodedMeta.height && (
                      <Badge>
                        {decodedMeta.width}×{decodedMeta.height}px
                      </Badge>
                    )}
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
