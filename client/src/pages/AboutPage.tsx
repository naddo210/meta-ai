import { Link } from 'react-router-dom';
import { Cpu, Layers, LockOpen, ShieldCheck } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import { usePageSeo } from '@/hooks/usePageSeo';

export function AboutPage() {
  usePageSeo({
    title: 'About PixelForge',
    description:
      'Learn how PixelForge combines browser Canvas/Web Workers with Sharp and ExifTool to deliver free, privacy-first image optimization without accounts.',
    path: '/about',
  });

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-12">
      <div className="space-y-2 border-b border-border-subtle pb-6">
        <h1 className="text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
          About PixelForge
        </h1>
        <p className="text-sm text-text-muted">
          Your Images. Smaller. Smarter. Better. — A free, public, developer-grade image
          optimization platform.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {[
          {
            icon: LockOpen,
            title: 'Zero Accounts & Open Access',
            text: 'PixelForge requires no login, signup, email address, API key, or subscription. Every tool opens directly.',
          },
          {
            icon: Cpu,
            title: 'Hybrid Architecture',
            text: 'Standard resizing, JPEG/WebP compression, SVG minification (SVGO), Base64 encoding, and color analysis run locally in your browser. Heavy or specialized pipelines (AVIF, TIFF, lossless quantization, ExifTool metadata editing/cleaning) use the stateless Sharp & ExifTool backend.',
          },
          {
            icon: Layers,
            title: 'Real Measurements Only',
            text: 'Every reported file size, dimension, savings percentage, and metadata verification comes from the actual output file—never estimates presented as results.',
          },
          {
            icon: ShieldCheck,
            title: 'Built for Web Performance & Privacy',
            text: 'Created for web developers, SEO specialists, agencies, photographers, and everyday creators who want predictable assets without clutter.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.title}>
              <CardContent className="space-y-2 p-5">
                <Icon className="h-4 w-4 text-accent" />
                <h2 className="text-sm font-semibold text-text-primary">{card.title}</h2>
                <p className="text-xs leading-relaxed text-text-muted">{card.text}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardContent className="space-y-3 p-5 text-xs leading-relaxed text-text-secondary">
          <h2 className="text-sm font-semibold text-text-primary">Explore Tools</h2>
          <p>
            Start with the{' '}
            <Link to="/image-compressor" className="font-medium text-accent hover:underline">
              Image Compressor
            </Link>
            , inspect or clean camera tags with the{' '}
            <Link to="/image-metadata-editor" className="font-medium text-accent hover:underline">
              Metadata Editor
            </Link>{' '}
            and{' '}
            <Link to="/image-metadata-cleaner" className="font-medium text-accent hover:underline">
              Metadata Cleaner
            </Link>
            , or generate production HTML picture sets in the{' '}
            <Link
              to="/responsive-image-generator"
              className="font-medium text-accent hover:underline"
            >
              Responsive Image Generator
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
