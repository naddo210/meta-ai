import { Card, CardContent } from '@/components/ui/Card';
import { usePageSeo } from '@/hooks/usePageSeo';

export function PrivacyPolicyPage() {
  usePageSeo({
    title: 'Privacy Policy — PixelForge',
    description:
      'PixelForge privacy policy: zero user accounts, no permanent image storage, local browser processing by default, and automatic temporary file deletion.',
    path: '/privacy-policy',
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      <div className="space-y-2 border-b border-border-subtle pb-6">
        <h1 className="text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
          Privacy Policy
        </h1>
        <p className="text-sm text-text-muted">
          Privacy-first image processing without accounts, tracking profiles, or persistent storage.
        </p>
      </div>

      <Card>
        <CardContent className="space-y-5 p-6 text-sm leading-relaxed text-text-secondary">
          <section className="space-y-1.5">
            <h2 className="text-base font-semibold text-text-primary">
              1. Local Browser vs. Server Processing
            </h2>
            <p className="text-xs text-text-muted">
              PixelForge uses a hybrid architecture. Operations marked{' '}
              <strong className="text-text-primary">Local · Browser</strong> (resizing, standard
              JPEG/WebP conversion and compression, Base64 conversion, image inspection, SVG
              optimization, and color palette extraction) run entirely inside your browser via HTML
              Canvas, Web Workers, and client-side libraries. Those images never leave your device.
            </p>
            <p className="text-xs text-text-muted">
              Operations marked <strong className="text-text-primary">Server · Sharp</strong> or{' '}
              <strong className="text-text-primary">Server · ExifTool</strong> (such as verified
              EXIF/IPTC/XMP editing, lossless metadata stripping, AVIF/TIFF encoding, lossless PNG
              quantization, or server-side bulk ZIP pipelines) transmit the image over HTTPS/HTTP
              solely for immediate processing.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-base font-semibold text-text-primary">
              2. Zero Permanent Image Storage
            </h2>
            <p className="text-xs text-text-muted">
              PixelForge does not maintain a database or cloud file storage for uploaded images.
              Server-side uploads are processed in memory or isolated UUID temporary files that are
              deleted immediately in a <code>finally</code> cleanup block, backed by an automatic
              periodic expiry sweep.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-base font-semibold text-text-primary">
              3. No Accounts, Emails, or Personal Data Collection
            </h2>
            <p className="text-xs text-text-muted">
              There is no registration, login, user profile, or payment system. Only lightweight UI
              preferences (such as light/dark theme) are optionally stored in your browser&apos;s{' '}
              <code>localStorage</code>. Uploaded image queues exist only in temporary browser memory
              and are cleared when you click &ldquo;Clear Workspace&rdquo; or close the tab.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-base font-semibold text-text-primary">
              4. Security &amp; Abuse Controls
            </h2>
            <p className="text-xs text-text-muted">
              Public API endpoints enforce magic-byte file signature verification, strict upload
              size limits, processing timeouts, concurrency caps, SVG script sanitization, and
              standard IP rate limiting without collecting personal accounts.
            </p>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
