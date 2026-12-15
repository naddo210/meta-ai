export type ProcessingEngine = 'browser' | 'server';

export type QueueStatus = 'waiting' | 'processing' | 'completed' | 'failed' | 'cancelled';

export interface WorkspaceFileItem {
  id: string;
  file: File;
  name: string;
  size: number;
  type: string;
  previewUrl: string;
  width?: number;
  height?: number;
  detectedFormat?: string;
  status: QueueStatus;
  error?: string;
}

export interface SessionOperation {
  id: string;
  tool: string;
  filename: string;
  originalSize: number;
  outputSize: number;
  percentSaved: number;
  engine: ProcessingEngine;
  timestamp: number;
}

export interface CompressionSummary {
  filename: string;
  format: string;
  mimeType: string;
  originalSize: number;
  outputSize: number;
  bytesSaved: number;
  percentSaved: number;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  qualityUsed: number | null;
  targetReached: boolean | null;
  warning: string | null;
  mode: string;
  engine: ProcessingEngine;
}

export interface StructuredMetadata {
  format: string;
  mimeType: string;
  fileSize: number;
  dimensions: { width: number; height: number };
  content: {
    description: string | null;
    title: string | null;
    keywords: string[];
    documentName: string | null;
    userComment: string | null;
  };
  authorCopyright: {
    artist: string | null;
    copyright: string | null;
    creator: string | null;
    usageTerms: string | null;
  };
  xmpPanel: {
    creatorTool: string | null;
    rating: number | null;
    label: string | null;
  };
  exif: Record<string, string | number | boolean | string[] | null>;
  iptc: Record<string, string | number | boolean | string[] | null>;
  xmp: Record<string, string | number | boolean | string[] | null>;
  formatNotes: string[];
  summary: {
    totalMetadataTags: number;
    hasExif: boolean;
    hasIptc: boolean;
    hasXmp: boolean;
    hasGps: boolean;
    hasCameraInfo: boolean;
    hasPersonalInfo: boolean;
    hasIccProfile: boolean;
  };
  raw: Record<string, string | number | boolean | string[]>;
}
