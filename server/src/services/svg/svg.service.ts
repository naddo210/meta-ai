import { optimize, type PluginConfig, type PresetDefaultOverrides } from 'svgo';
import { sanitizeSvgContent } from '../../utils/fileSignature.js';

export interface SvgOptimizeOptions {
  removeComments?: boolean;
  removeMetadata?: boolean;
  cleanupIds?: boolean;
  collapseGroups?: boolean;
  precision?: number;
  prettify?: boolean;
}

export interface SvgOptimizeResult {
  optimizedSvg: string;
  originalSize: number;
  optimizedSize: number;
  bytesSaved: number;
  percentSaved: number;
  hasViewBox: boolean;
}

export function optimizeSvg(rawSvg: string, opts: SvgOptimizeOptions = {}): SvgOptimizeResult {
  const sanitized = sanitizeSvgContent(rawSvg);
  const originalSize = Buffer.byteLength(rawSvg, 'utf8');
  const floatPrecision = Math.min(6, Math.max(1, Math.round(opts.precision ?? 2)));

  const overrides: PresetDefaultOverrides = {};
  if (opts.removeComments === false) overrides.removeComments = false;
  if (opts.removeMetadata === false) overrides.removeMetadata = false;
  if (opts.cleanupIds === false) overrides.cleanupIds = false;
  if (opts.collapseGroups === false) overrides.collapseGroups = false;

  const plugins: PluginConfig[] = [
    {
      name: 'preset-default',
      params: {
        floatPrecision,
        overrides,
      },
    },
    'removeScripts',
  ];

  const result = optimize(sanitized, {
    multipass: true,
    js2svg: opts.prettify ? { indent: 2, pretty: true } : { pretty: false },
    plugins,
  });

  const optimizedSvg = result.data;
  const optimizedSize = Buffer.byteLength(optimizedSvg, 'utf8');
  const bytesSaved = originalSize - optimizedSize;

  return {
    optimizedSvg,
    originalSize,
    optimizedSize,
    bytesSaved,
    percentSaved: originalSize > 0 ? Number(((bytesSaved / originalSize) * 100).toFixed(2)) : 0,
    hasViewBox: /\bviewBox\s*=\s*["'][^"']+["']/i.test(optimizedSvg),
  };
}
