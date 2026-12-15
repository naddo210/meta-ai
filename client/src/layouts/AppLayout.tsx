import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ChevronDown,
  Eraser,
  FileCode2,
  FileImage,
  FolderArchive,
  LayoutGrid,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  Palette,
  RefreshCw,
  ScanSearch,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { Button, cn } from '@/components/ui/Button';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { TOOLS_REGISTRY } from '@/utils/toolsRegistry';
import { formatBytes } from '@/utils/format';

const TOOL_ICON_MAP: Record<string, typeof Minimize2> = {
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

function PixelForgeMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="7" className="fill-zinc-950 dark:fill-zinc-100" />
      <rect x="6" y="6" width="9" height="9" rx="2" className="fill-white dark:fill-zinc-950" />
      <rect x="17" y="6" width="9" height="9" rx="2" fill="#2563EB" />
      <rect x="6" y="17" width="9" height="9" rx="2" fill="#2563EB" opacity="0.55" />
      <rect
        x="17"
        y="17"
        width="9"
        height="9"
        rx="2"
        className="fill-white/25 dark:fill-zinc-950/25"
      />
    </svg>
  );
}

interface AppLayoutProps {
  children: ReactNode;
  showSidebar?: boolean;
}

export function AppLayout({ children, showSidebar = true }: AppLayoutProps) {
  const { pathname } = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const {
    theme,
    toggleTheme,
    files,
    totalProcessedCount,
    totalBytesSaved,
    recentOps,
    clearWorkspace,
  } = useWorkspaceStore();

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const primarySidebarTools = TOOLS_REGISTRY.filter(
    (t) => t.category === 'optimize' || t.category === 'metadata',
  );
  const devTools = TOOLS_REGISTRY.filter((t) => t.category === 'developer');
  const hasWorkspaceActivity = files.length > 0 || recentOps.length > 0;

  return (
    <div className="flex min-h-screen flex-col bg-bg-primary text-text-primary">
      {/* Global Header */}
      <header className="sticky top-0 z-40 border-b border-border-subtle bg-bg-primary/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-5">
            <Link to="/" className="flex items-center gap-2.5 text-sm font-semibold tracking-tight">
              <PixelForgeMark />
              <span>PixelForge</span>
            </Link>

            <nav className="hidden items-center gap-1 md:flex">
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary"
                  >
                    Tools
                    <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="start"
                    sideOffset={8}
                    className="z-50 w-[560px] rounded-xl border border-border-subtle bg-bg-primary p-3 shadow-lg"
                  >
                    <div className="grid grid-cols-2 gap-1.5">
                      {TOOLS_REGISTRY.map((tool) => {
                        const Icon = TOOL_ICON_MAP[tool.id] ?? SlidersHorizontal;
                        return (
                          <DropdownMenu.Item key={tool.id} asChild>
                            <Link
                              to={tool.path}
                              className="flex items-start gap-2.5 rounded-lg p-2 text-left transition-colors hover:bg-bg-secondary focus:bg-bg-secondary focus:outline-none"
                            >
                              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-bg-secondary text-accent">
                                <Icon className="h-3.5 w-3.5" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-text-primary">{tool.name}</p>
                                <p className="truncate text-[11px] text-text-muted">{tool.shortName}</p>
                              </div>
                            </Link>
                          </DropdownMenu.Item>
                        );
                      })}
                    </div>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>

              <Link
                to="/#features"
                className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary"
              >
                Features
              </Link>
              <Link
                to="/about"
                className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary"
              >
                About
              </Link>
              <Link
                to="/privacy-policy"
                className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary"
              >
                Privacy
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {hasWorkspaceActivity && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={clearWorkspace}
                title="Clear temporary session files and stats"
              >
                <Trash2 className="h-3.5 w-3.5 text-text-muted" />
                <span className="hidden sm:inline">Clear Workspace</span>
                <span className="rounded bg-bg-tertiary px-1.5 py-0.5 font-mono text-[10px]">
                  {files.length}
                </span>
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="max-h-[75vh] overflow-y-auto border-t border-border-subtle bg-bg-primary p-4 md:hidden">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Link to="/" className="rounded-md bg-bg-secondary px-3 py-1.5 text-xs font-medium">
                  Home
                </Link>
                <Link to="/about" className="rounded-md bg-bg-secondary px-3 py-1.5 text-xs font-medium">
                  About
                </Link>
                <Link
                  to="/privacy-policy"
                  className="rounded-md bg-bg-secondary px-3 py-1.5 text-xs font-medium"
                >
                  Privacy
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {TOOLS_REGISTRY.map((tool) => (
                  <Link
                    key={tool.id}
                    to={tool.path}
                    className={cn(
                      'rounded-lg border px-2.5 py-2 text-xs font-medium',
                      pathname === tool.path
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-border-subtle bg-bg-secondary text-text-secondary',
                    )}
                  >
                    {tool.shortName}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Content + Tool Sidebar */}
      <div className="mx-auto flex w-full max-w-[1440px] flex-1">
        {showSidebar && (
          <aside className="hidden w-60 shrink-0 border-r border-border-subtle bg-bg-secondary/40 px-3 py-5 lg:flex lg:flex-col lg:justify-between">
            <div className="space-y-5">
              <div>
                <p className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Optimization & Metadata
                </p>
                <div className="space-y-0.5">
                  {primarySidebarTools.map((tool) => {
                    const Icon = TOOL_ICON_MAP[tool.id] ?? SlidersHorizontal;
                    return (
                      <NavLink
                        key={tool.id}
                        to={tool.path}
                        className={({ isActive }) =>
                          cn(
                            'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors',
                            isActive
                              ? 'bg-accent-soft text-accent'
                              : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary',
                          )
                        }
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{tool.shortName}</span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Developer Utilities
                </p>
                <div className="space-y-0.5">
                  {devTools.map((tool) => {
                    const Icon = TOOL_ICON_MAP[tool.id] ?? SlidersHorizontal;
                    return (
                      <NavLink
                        key={tool.id}
                        to={tool.path}
                        className={({ isActive }) =>
                          cn(
                            'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                            isActive
                              ? 'bg-accent-soft text-accent'
                              : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary',
                          )
                        }
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{tool.shortName}</span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-6 rounded-xl border border-border-subtle bg-bg-primary p-3 text-xs">
              <div className="flex items-center justify-between font-semibold text-text-primary">
                <span>Session Workspace</span>
                <Shield className="h-3.5 w-3.5 text-emerald-600" />
              </div>
              <dl className="mt-2.5 space-y-1 text-[11px] text-text-muted">
                <div className="flex justify-between">
                  <dt>Queued files</dt>
                  <dd className="font-mono text-text-primary">{files.length}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Processed</dt>
                  <dd className="font-mono text-text-primary">{totalProcessedCount}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Total saved</dt>
                  <dd className="font-mono text-emerald-600 dark:text-emerald-400">
                    {formatBytes(totalBytesSaved)}
                  </dd>
                </div>
              </dl>
            </div>
          </aside>
        )}

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>

      {/* Footer */}
      <footer className="border-t border-border-subtle bg-bg-secondary/50">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-8 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <PixelForgeMark />
              <span>PixelForge</span>
            </div>
            <p className="text-xs text-text-muted">
              Your Images. Smaller. Smarter. Better. Free, public, zero login, ephemeral processing.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-text-secondary">
            <Link to="/image-compressor" className="hover:text-text-primary">
              Compressor
            </Link>
            <Link to="/image-converter" className="hover:text-text-primary">
              Converter
            </Link>
            <Link to="/image-metadata-editor" className="hover:text-text-primary">
              Metadata Editor
            </Link>
            <Link to="/image-metadata-cleaner" className="hover:text-text-primary">
              Metadata Cleaner
            </Link>
            <Link to="/bulk-image-processor" className="hover:text-text-primary">
              Bulk Processor
            </Link>
            <Link to="/privacy-policy" className="hover:text-text-primary">
              Privacy Policy
            </Link>
            <Link to="/about" className="hover:text-text-primary">
              About
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
