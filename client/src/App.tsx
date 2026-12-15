import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AppLayout } from '@/layouts/AppLayout';
import { HomePage } from '@/pages/HomePage';

const AboutPage = lazy(() =>
  import('@/pages/AboutPage').then((m) => ({ default: m.AboutPage })),
);
const PrivacyPolicyPage = lazy(() =>
  import('@/pages/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage })),
);
const CompressorPage = lazy(() =>
  import('@/features/compressor/CompressorPage').then((m) => ({ default: m.CompressorPage })),
);
const ConverterPage = lazy(() =>
  import('@/features/converter/ConverterPage').then((m) => ({ default: m.ConverterPage })),
);
const ResizerPage = lazy(() =>
  import('@/features/resizer/ResizerPage').then((m) => ({ default: m.ResizerPage })),
);
const MetadataEditorPage = lazy(() =>
  import('@/features/metadata/MetadataEditorPage').then((m) => ({
    default: m.MetadataEditorPage,
  })),
);
const MetadataCleanerPage = lazy(() =>
  import('@/features/cleaner/MetadataCleanerPage').then((m) => ({
    default: m.MetadataCleanerPage,
  })),
);
const SeoOptimizerPage = lazy(() =>
  import('@/features/seo/SeoOptimizerPage').then((m) => ({ default: m.SeoOptimizerPage })),
);
const BulkProcessorPage = lazy(() =>
  import('@/features/bulk/BulkProcessorPage').then((m) => ({ default: m.BulkProcessorPage })),
);
const ImageAnalyzerPage = lazy(() =>
  import('@/features/developer-tools/ImageAnalyzerPage').then((m) => ({
    default: m.ImageAnalyzerPage,
  })),
);
const ResponsiveGeneratorPage = lazy(() =>
  import('@/features/developer-tools/ResponsiveGeneratorPage').then((m) => ({
    default: m.ResponsiveGeneratorPage,
  })),
);
const SvgOptimizerPage = lazy(() =>
  import('@/features/developer-tools/SvgOptimizerPage').then((m) => ({
    default: m.SvgOptimizerPage,
  })),
);
const FaviconGeneratorPage = lazy(() =>
  import('@/features/developer-tools/FaviconGeneratorPage').then((m) => ({
    default: m.FaviconGeneratorPage,
  })),
);
const Base64ConverterPage = lazy(() =>
  import('@/features/developer-tools/Base64ConverterPage').then((m) => ({
    default: m.Base64ConverterPage,
  })),
);
const ColorPalettePage = lazy(() =>
  import('@/features/developer-tools/ColorPalettePage').then((m) => ({
    default: m.ColorPalettePage,
  })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[260px] items-center justify-center gap-2 text-xs text-text-muted">
      <Loader2 className="h-4 w-4 animate-spin text-accent" />
      <span>Loading tool workspace…</span>
    </div>
  );
}

class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[PixelForge UI Error]', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-lg py-16 text-center">
          <h1 className="text-lg font-semibold">Something went wrong</h1>
          <p className="mt-2 text-xs text-text-muted">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white"
          >
            Reload Workspace
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <Suspense
          fallback={
            <AppLayout>
              <RouteLoadingFallback />
            </AppLayout>
          }
        >
          <Routes>
            <Route
              path="/"
              element={
                <AppLayout showSidebar={false}>
                  <HomePage />
                </AppLayout>
              }
            />
            <Route
              path="/image-compressor"
              element={
                <AppLayout>
                  <CompressorPage />
                </AppLayout>
              }
            />
            <Route
              path="/image-converter"
              element={
                <AppLayout>
                  <ConverterPage />
                </AppLayout>
              }
            />
            <Route
              path="/image-metadata-editor"
              element={
                <AppLayout>
                  <MetadataEditorPage />
                </AppLayout>
              }
            />
            <Route
              path="/image-metadata-cleaner"
              element={
                <AppLayout>
                  <MetadataCleanerPage />
                </AppLayout>
              }
            />
            <Route
              path="/image-resizer"
              element={
                <AppLayout>
                  <ResizerPage />
                </AppLayout>
              }
            />
            <Route
              path="/image-seo-optimizer"
              element={
                <AppLayout>
                  <SeoOptimizerPage />
                </AppLayout>
              }
            />
            <Route
              path="/bulk-image-processor"
              element={
                <AppLayout>
                  <BulkProcessorPage />
                </AppLayout>
              }
            />
            <Route
              path="/image-analyzer"
              element={
                <AppLayout>
                  <ImageAnalyzerPage />
                </AppLayout>
              }
            />
            <Route
              path="/responsive-image-generator"
              element={
                <AppLayout>
                  <ResponsiveGeneratorPage />
                </AppLayout>
              }
            />
            <Route
              path="/svg-optimizer"
              element={
                <AppLayout>
                  <SvgOptimizerPage />
                </AppLayout>
              }
            />
            <Route
              path="/favicon-generator"
              element={
                <AppLayout>
                  <FaviconGeneratorPage />
                </AppLayout>
              }
            />
            <Route
              path="/base64-converter"
              element={
                <AppLayout>
                  <Base64ConverterPage />
                </AppLayout>
              }
            />
            <Route
              path="/color-palette-extractor"
              element={
                <AppLayout>
                  <ColorPalettePage />
                </AppLayout>
              }
            />
            <Route
              path="/privacy-policy"
              element={
                <AppLayout showSidebar={false}>
                  <PrivacyPolicyPage />
                </AppLayout>
              }
            />
            <Route
              path="/about"
              element={
                <AppLayout showSidebar={false}>
                  <AboutPage />
                </AppLayout>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
