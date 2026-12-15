import fs from 'node:fs/promises';
import { ExifTool, type Tags } from 'exiftool-vendored';
import sharp from 'sharp';
import {
  getExtensionForFormat,
  getMimeForFormat,
  type SupportedFormat,
  validateUploadedImage,
} from '../../utils/fileSignature.js';
import { withTempFile } from '../../utils/tempFiles.js';
import { AppError } from '../../utils/timeout.js';

const exiftool = new ExifTool({ taskTimeoutMillis: 15_000, maxProcs: 1 });

export async function closeExifTool(): Promise<void> {
  await exiftool.end();
}

const FORBIDDEN_SYSTEM_KEYS = new Set([
  'SourceFile',
  'Directory',
  'FileName',
  'FilePermissions',
  'FileAccessDate',
  'FileInodeChangeDate',
  'FileModifyDate',
  'FileSize',
  'ExifToolVersion',
  'errors',
  'warnings',
]);

function normalizeTagValue(value: unknown): string | number | boolean | string[] | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => String(item));
  }
  if (typeof value === 'object') {
    const obj = value as { rawValue?: unknown; toString?: () => string };
    if (obj.rawValue !== undefined) {
      return String(obj.rawValue);
    }
    if (typeof obj.toString === 'function') {
      const str = obj.toString();
      if (str && str !== '[object Object]') return str;
    }
    return JSON.stringify(value);
  }
  return String(value);
}

function sanitizeRawTags(tags: Tags | Record<string, unknown>): Record<string, string | number | boolean | string[]> {
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, val] of Object.entries(tags)) {
    const bareKey = key.includes(':') ? key.split(':').slice(1).join(':') : key;
    if (FORBIDDEN_SYSTEM_KEYS.has(key) || FORBIDDEN_SYSTEM_KEYS.has(bareKey)) continue;
    const normalized = normalizeTagValue(val);
    if (normalized !== null && normalized !== '') {
      out[key] = normalized;
    }
  }
  return out;
}

export interface StructuredMetadata {
  format: string;
  mimeType: string;
  fileSize: number;
  dimensions: {
    width: number;
    height: number;
  };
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

const TECHNICAL_SYSTEM_KEYS = new Set([
  'FileType',
  'FileTypeExtension',
  'MIMEType',
  'ImageWidth',
  'ImageHeight',
  'ImageSize',
  'Megapixels',
  'EncodingProcess',
  'BitsPerSample',
  'ColorComponents',
  'YCbCrSubSampling',
  'JFIFVersion',
  'ResolutionUnit',
  'XResolution',
  'YResolution',
  'BitDepth',
  'ColorType',
  'Compression',
  'Filter',
  'Interlace',
  'VP8Version',
  'Alpha',
]);

function pickField(
  raw: Record<string, unknown>,
  keys: string[],
): string | number | boolean | string[] | null {
  for (const k of keys) {
    if (raw[k] !== undefined && raw[k] !== null && raw[k] !== '') {
      return normalizeTagValue(raw[k]);
    }
  }
  return null;
}

function pickString(raw: Record<string, unknown>, keys: string[]): string | null {
  const val = pickField(raw, keys);
  if (val === null) return null;
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

function toKeywordArray(val: unknown): string[] {
  if (val === null || val === undefined) return [];
  if (Array.isArray(val)) {
    return val.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof val === 'string') {
    return val
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [String(val)];
}

function getFormatCapabilityNotes(format: string): string[] {
  if (format === 'webp' || format === 'avif') {
    return [
      `${format.toUpperCase()} stores metadata via XMP and EXIF containers; legacy IPTC IIM tags are omitted by this format.`,
    ];
  }
  if (format === 'png') {
    return [
      'PNG stores XMP, EXIF (eXIf chunk), and IPTC metadata blocks; legacy IPTC visibility can vary across external desktop viewers.',
    ];
  }
  if (format === 'gif') {
    return ['GIF supports XMP metadata and comments; EXIF and IPTC editing are not supported for GIF.'];
  }
  return ['Full EXIF, IPTC (UTF-8), and XMP metadata standards are supported.'];
}

function buildStructuredMetadata(
  plainTags: Record<string, string | number | boolean | string[]>,
  groupedTags: Record<string, string | number | boolean | string[]>,
  format: string,
  mimeType: string,
  fileSize: number,
  width: number,
  height: number,
  hasIcc: boolean,
): StructuredMetadata {
  const content = {
    description: pickString(groupedTags, [
      'XMP-dc:Description',
      'IPTC:Caption-Abstract',
      'IFD0:ImageDescription',
      'PNG:Description',
    ]) ?? pickString(plainTags, ['Description', 'Caption-Abstract', 'ImageDescription']),
    title: pickString(groupedTags, [
      'XMP-dc:Title',
      'IPTC:ObjectName',
      'XMP-photoshop:Headline',
      'PNG:Title',
    ]) ?? pickString(plainTags, ['Title', 'ObjectName', 'Headline']),
    keywords: toKeywordArray(
      pickField(groupedTags, ['XMP-dc:Subject', 'IPTC:Keywords']) ??
        pickField(plainTags, ['Subject', 'Keywords']),
    ),
    documentName: pickString(groupedTags, [
      'IFD0:DocumentName',
      'XMP-xmpMM:DocumentID',
    ]) ?? pickString(plainTags, ['DocumentName', 'DocumentID']),
    userComment: pickString(groupedTags, [
      'ExifIFD:UserComment',
      'XMP-exif:UserComment',
      'PNG:Comment',
    ]) ?? pickString(plainTags, ['UserComment', 'Comment']),
  };

  const authorCopyright = {
    artist: pickString(groupedTags, ['IFD0:Artist']) ?? pickString(plainTags, ['Artist']),
    copyright: pickString(groupedTags, [
      'IFD0:Copyright',
      'IPTC:CopyrightNotice',
      'XMP-dc:Rights',
      'PNG:Copyright',
    ]) ?? pickString(plainTags, ['Copyright', 'CopyrightNotice', 'Rights']),
    creator: pickString(groupedTags, [
      'XMP-dc:Creator',
      'IPTC:By-line',
      'PNG:Author',
    ]) ?? pickString(plainTags, ['By-line', 'Creator', 'Author']),
    usageTerms: pickString(groupedTags, ['XMP-xmpRights:UsageTerms']) ?? pickString(plainTags, ['UsageTerms']),
  };

  const rawRating = pickField(groupedTags, ['XMP-xmp:Rating']) ?? pickField(plainTags, ['Rating']);
  const parsedRating =
    rawRating !== null && rawRating !== undefined && Number.isFinite(Number(rawRating))
      ? Math.min(5, Math.max(0, Math.round(Number(rawRating))))
      : null;

  const xmpPanel = {
    creatorTool:
      pickString(groupedTags, ['XMP-xmp:CreatorTool']) ?? pickString(plainTags, ['CreatorTool']),
    rating: parsedRating,
    label: pickString(groupedTags, ['XMP-xmp:Label']) ?? pickString(plainTags, ['Label']),
  };

  const exif = {
    cameraMake: pickField(plainTags, ['Make']),
    cameraModel: pickField(plainTags, ['Model']),
    lensModel: pickField(plainTags, ['LensModel', 'LensID', 'Lens']),
    dateTaken: pickField(plainTags, ['DateTimeOriginal', 'CreateDate', 'ModifyDate']),
    exposureTime: pickField(plainTags, ['ExposureTime', 'ShutterSpeedValue']),
    aperture: pickField(plainTags, ['FNumber', 'ApertureValue']),
    iso: pickField(plainTags, ['ISO', 'ISOSpeedRatings']),
    focalLength: pickField(plainTags, ['FocalLength', 'FocalLengthIn35mmFormat']),
    gpsLatitude: pickField(plainTags, ['GPSLatitude']),
    gpsLongitude: pickField(plainTags, ['GPSLongitude']),
    gpsAltitude: pickField(plainTags, ['GPSAltitude']),
    orientation: pickField(plainTags, ['Orientation']),
    software: pickField(plainTags, ['Software', 'ProcessingSoftware']),
    userComment: content.userComment,
    documentName: content.documentName,
    artist: authorCopyright.artist,
  };

  const iptc = {
    creator: authorCopyright.creator,
    copyright: authorCopyright.copyright,
    credit: pickField(plainTags, ['Credit']),
    source: pickField(plainTags, ['Source']),
    caption: content.description,
    description: content.title,
    keywords: content.keywords.length > 0 ? content.keywords : null,
    instructions: pickField(plainTags, ['SpecialInstructions', 'Instructions']),
  };

  const xmp = {
    author: authorCopyright.creator,
    title: content.title,
    description: content.description,
    rights: authorCopyright.copyright,
    usageTerms: authorCopyright.usageTerms,
    creatorTool: xmpPanel.creatorTool,
    rating: xmpPanel.rating,
    label: xmpPanel.label,
    subject: content.keywords.length > 0 ? content.keywords : null,
  };

  const presentMetadataKeys = Object.keys(plainTags).filter((k) => !TECHNICAL_SYSTEM_KEYS.has(k));

  const hasExif = Object.values(exif).some((v) => v !== null);
  const hasIptc = Object.values(iptc).some((v) => v !== null);
  const hasXmp = Object.values(xmp).some((v) => v !== null);
  const hasGps = exif.gpsLatitude !== null || exif.gpsLongitude !== null || exif.gpsAltitude !== null;
  const hasCameraInfo =
    exif.cameraMake !== null ||
    exif.cameraModel !== null ||
    exif.lensModel !== null ||
    exif.exposureTime !== null ||
    exif.iso !== null;
  const hasPersonalInfo =
    hasGps ||
    authorCopyright.artist !== null ||
    authorCopyright.creator !== null ||
    authorCopyright.copyright !== null;

  return {
    format,
    mimeType,
    fileSize,
    dimensions: { width, height },
    content,
    authorCopyright,
    xmpPanel,
    exif,
    iptc,
    xmp,
    formatNotes: getFormatCapabilityNotes(format),
    summary: {
      totalMetadataTags: presentMetadataKeys.length,
      hasExif,
      hasIptc,
      hasXmp,
      hasGps,
      hasCameraInfo,
      hasPersonalInfo,
      hasIccProfile: hasIcc,
    },
    raw: plainTags,
  };
}

async function readTagsBoth(tempPath: string) {
  const [plain, grouped] = await Promise.all([
    exiftool.read(tempPath),
    exiftool.read(tempPath, ['-G1']),
  ]);
  return {
    plainTags: sanitizeRawTags(plain),
    groupedTags: sanitizeRawTags(grouped),
  };
}

export async function readMetadata(
  buffer: Buffer,
  originalName: string,
  declaredMime?: string,
): Promise<StructuredMetadata> {
  const validated = await validateUploadedImage(buffer, originalName, declaredMime, [
    'jpeg',
    'png',
    'webp',
    'avif',
    'tiff',
    'gif',
  ]);

  const sharpMeta = await sharp(buffer).metadata();
  const ext = getExtensionForFormat(validated.format);

  const { plainTags, groupedTags } = await withTempFile(buffer, ext, readTagsBoth);

  return buildStructuredMetadata(
    plainTags,
    groupedTags,
    validated.format,
    validated.mimeType,
    buffer.length,
    validated.width ?? sharpMeta.width ?? 0,
    validated.height ?? sharpMeta.height ?? 0,
    Boolean(sharpMeta.icc),
  );
}

export interface MetadataEditInput {
  content?: {
    description?: string | null;
    title?: string | null;
    keywords?: string[] | null;
    documentName?: string | null;
    userComment?: string | null;
  };
  authorCopyright?: {
    artist?: string | null;
    copyright?: string | null;
    creator?: string | null;
    usageTerms?: string | null;
  };
  xmpPanel?: {
    creatorTool?: string | null;
    rating?: number | null;
    label?: string | null;
  };
  exif?: {
    cameraMake?: string;
    cameraModel?: string;
    lensModel?: string;
    dateTaken?: string;
    orientation?: number;
    gpsLatitude?: number | string;
    gpsLongitude?: number | string;
  };
  iptc?: {
    creator?: string;
    copyright?: string;
    credit?: string;
    source?: string;
    caption?: string;
    keywords?: string[];
    instructions?: string;
  };
  xmp?: {
    author?: string;
    title?: string;
    description?: string;
    rights?: string;
    subject?: string[];
  };
}

export interface MetadataEditResult {
  buffer: Buffer;
  format: string;
  mimeType: string;
  extension: string;
  originalSize: number;
  outputSize: number;
  verified: boolean;
  updatedFields: Array<{ field: string; value: unknown; mappedTags: string[] }>;
  rejectedOrUnsupportedFields: Array<{ field: string; reason: string }>;
  formatNotes: string[];
  metadata: StructuredMetadata;
}

function toTagComparable(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean).join(',');
  return String(val).trim();
}

const IPTC_CAPABLE_FORMATS = new Set<SupportedFormat>(['jpeg', 'tiff', 'png']);

interface VerificationCheck {
  label: string;
  readKeys: string[];
  expected: unknown;
  mappedTags: string[];
  isNumeric?: boolean;
  isKeywordList?: boolean;
}

export async function editMetadata(
  buffer: Buffer,
  originalName: string,
  declaredMime: string | undefined,
  edits: MetadataEditInput,
): Promise<MetadataEditResult> {
  const validated = await validateUploadedImage(buffer, originalName, declaredMime, [
    'jpeg',
    'png',
    'webp',
    'avif',
    'tiff',
  ]);

  const supportsIptc = IPTC_CAPABLE_FORMATS.has(validated.format);
  const ext = getExtensionForFormat(validated.format);
  const writeMap: Record<string, string | number | string[] | null> = {};
  const requestedChecks: VerificationCheck[] = [];

  const addIptcTag = (key: string, value: string | string[] | null) => {
    if (!supportsIptc) return;
    writeMap['IPTC:CodedCharacterSet'] = 'UTF8';
    writeMap[key] = value;
  };

  // 1. CONTENT SECTION
  if (edits.content) {
    if (edits.content.description !== undefined) {
      const val = edits.content.description === '' ? null : edits.content.description;
      writeMap['XMP:Description'] = val;
      addIptcTag('IPTC:Caption-Abstract', val);
      requestedChecks.push({
        label: 'content.description',
        readKeys: ['XMP-dc:Description', 'IPTC:Caption-Abstract'],
        expected: val,
        mappedTags: supportsIptc ? ['XMP:Description', 'IPTC:Caption-Abstract'] : ['XMP:Description'],
      });
    }

    if (edits.content.title !== undefined) {
      const val = edits.content.title === '' ? null : edits.content.title;
      writeMap['XMP:Title'] = val;
      addIptcTag('IPTC:ObjectName', val);
      requestedChecks.push({
        label: 'content.title',
        readKeys: ['XMP-dc:Title', 'IPTC:ObjectName'],
        expected: val,
        mappedTags: supportsIptc ? ['XMP:Title', 'IPTC:ObjectName'] : ['XMP:Title'],
      });
    }

    if (edits.content.keywords !== undefined) {
      const cleanList = (edits.content.keywords ?? []).map((k) => k.trim()).filter(Boolean);
      const val = cleanList.length > 0 ? cleanList : null;
      writeMap['XMP:Subject'] = val;
      addIptcTag('IPTC:Keywords', val);
      requestedChecks.push({
        label: 'content.keywords',
        readKeys: ['XMP-dc:Subject', 'IPTC:Keywords'],
        expected: cleanList,
        mappedTags: supportsIptc ? ['XMP:Subject', 'IPTC:Keywords'] : ['XMP:Subject'],
        isKeywordList: true,
      });
    }

    if (edits.content.documentName !== undefined) {
      const val = edits.content.documentName === '' ? null : edits.content.documentName;
      writeMap['EXIF:DocumentName'] = val;
      writeMap['XMP:DocumentID'] = val;
      requestedChecks.push({
        label: 'content.documentName',
        readKeys: ['IFD0:DocumentName', 'XMP-xmpMM:DocumentID'],
        expected: val,
        mappedTags: ['EXIF:DocumentName', 'XMP:DocumentID'],
      });
    }

    if (edits.content.userComment !== undefined) {
      const val = edits.content.userComment === '' ? null : edits.content.userComment;
      writeMap['EXIF:UserComment'] = val;
      writeMap['XMP:UserComment'] = val;
      requestedChecks.push({
        label: 'content.userComment',
        readKeys: ['ExifIFD:UserComment', 'XMP-exif:UserComment'],
        expected: val,
        mappedTags: ['EXIF:UserComment', 'XMP:UserComment'],
      });
    }
  }

  // 2. AUTHOR & COPYRIGHT SECTION
  if (edits.authorCopyright) {
    if (edits.authorCopyright.artist !== undefined) {
      const val = edits.authorCopyright.artist === '' ? null : edits.authorCopyright.artist;
      writeMap['EXIF:Artist'] = val;
      requestedChecks.push({
        label: 'authorCopyright.artist',
        readKeys: ['IFD0:Artist'],
        expected: val,
        mappedTags: ['EXIF:Artist'],
      });
    }

    if (edits.authorCopyright.copyright !== undefined) {
      const val = edits.authorCopyright.copyright === '' ? null : edits.authorCopyright.copyright;
      writeMap['EXIF:Copyright'] = val;
      writeMap['XMP:Rights'] = val;
      addIptcTag('IPTC:CopyrightNotice', val);
      requestedChecks.push({
        label: 'authorCopyright.copyright',
        readKeys: ['IFD0:Copyright', 'XMP-dc:Rights', 'IPTC:CopyrightNotice'],
        expected: val,
        mappedTags: supportsIptc
          ? ['EXIF:Copyright', 'IPTC:CopyrightNotice', 'XMP:Rights']
          : ['EXIF:Copyright', 'XMP:Rights'],
      });
    }

    if (edits.authorCopyright.creator !== undefined) {
      const val = edits.authorCopyright.creator === '' ? null : edits.authorCopyright.creator;
      writeMap['XMP:Creator'] = val;
      addIptcTag('IPTC:By-line', val);
      requestedChecks.push({
        label: 'authorCopyright.creator',
        readKeys: ['XMP-dc:Creator', 'IPTC:By-line'],
        expected: val,
        mappedTags: supportsIptc ? ['XMP:Creator', 'IPTC:By-line'] : ['XMP:Creator'],
      });
    }

    if (edits.authorCopyright.usageTerms !== undefined) {
      const val = edits.authorCopyright.usageTerms === '' ? null : edits.authorCopyright.usageTerms;
      writeMap['XMP:UsageTerms'] = val;
      requestedChecks.push({
        label: 'authorCopyright.usageTerms',
        readKeys: ['XMP-xmpRights:UsageTerms'],
        expected: val,
        mappedTags: ['XMP:UsageTerms'],
      });
    }
  }

  // 3. XMP SECTION
  if (edits.xmpPanel) {
    if (edits.xmpPanel.creatorTool !== undefined) {
      const val = edits.xmpPanel.creatorTool === '' ? null : edits.xmpPanel.creatorTool;
      writeMap['XMP:CreatorTool'] = val;
      requestedChecks.push({
        label: 'xmpPanel.creatorTool',
        readKeys: ['XMP-xmp:CreatorTool'],
        expected: val,
        mappedTags: ['XMP:CreatorTool'],
      });
    }

    if (edits.xmpPanel.rating !== undefined) {
      const val = edits.xmpPanel.rating;
      if (val !== null && (!Number.isInteger(val) || val < 0 || val > 5)) {
        throw new AppError('XMP Rating must be an integer between 0 and 5.', 400, 'INVALID_RATING');
      }
      writeMap['XMP:Rating'] = val;
      requestedChecks.push({
        label: 'xmpPanel.rating',
        readKeys: ['XMP-xmp:Rating'],
        expected: val,
        mappedTags: ['XMP:Rating'],
        isNumeric: true,
      });
    }

    if (edits.xmpPanel.label !== undefined) {
      const val = edits.xmpPanel.label === '' ? null : edits.xmpPanel.label;
      writeMap['XMP:Label'] = val;
      requestedChecks.push({
        label: 'xmpPanel.label',
        readKeys: ['XMP-xmp:Label'],
        expected: val,
        mappedTags: ['XMP:Label'],
      });
    }
  }

  // Legacy/Technical EXIF + IPTC + XMP fields
  if (edits.exif) {
    if (edits.exif.cameraMake !== undefined) {
      const val = edits.exif.cameraMake === '' ? null : edits.exif.cameraMake;
      writeMap['EXIF:Make'] = val;
      requestedChecks.push({
        label: 'exif.cameraMake',
        readKeys: ['IFD0:Make'],
        expected: val,
        mappedTags: ['EXIF:Make'],
      });
    }
    if (edits.exif.cameraModel !== undefined) {
      const val = edits.exif.cameraModel === '' ? null : edits.exif.cameraModel;
      writeMap['EXIF:Model'] = val;
      requestedChecks.push({
        label: 'exif.cameraModel',
        readKeys: ['IFD0:Model'],
        expected: val,
        mappedTags: ['EXIF:Model'],
      });
    }
    if (edits.exif.lensModel !== undefined) {
      const val = edits.exif.lensModel === '' ? null : edits.exif.lensModel;
      writeMap['EXIF:LensModel'] = val;
      requestedChecks.push({
        label: 'exif.lensModel',
        readKeys: ['ExifIFD:LensModel'],
        expected: val,
        mappedTags: ['EXIF:LensModel'],
      });
    }
    if (edits.exif.dateTaken !== undefined) {
      const val = edits.exif.dateTaken === '' ? null : edits.exif.dateTaken;
      writeMap['EXIF:DateTimeOriginal'] = val;
      writeMap['EXIF:CreateDate'] = val;
      requestedChecks.push({
        label: 'exif.dateTaken',
        readKeys: ['ExifIFD:DateTimeOriginal'],
        expected: val,
        mappedTags: ['EXIF:DateTimeOriginal', 'EXIF:CreateDate'],
      });
    }
    if (edits.exif.orientation !== undefined) {
      writeMap['EXIF:Orientation#'] = edits.exif.orientation;
      requestedChecks.push({
        label: 'exif.orientation',
        readKeys: ['IFD0:Orientation'],
        expected: edits.exif.orientation,
        mappedTags: ['EXIF:Orientation'],
      });
    }
    if (edits.exif.gpsLatitude !== undefined && edits.exif.gpsLatitude !== '') {
      const latNum = Number(edits.exif.gpsLatitude);
      if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
        throw new AppError('GPS latitude must be between -90 and 90.', 400, 'INVALID_GPS');
      }
      writeMap['EXIF:GPSLatitude'] = Math.abs(latNum);
      writeMap['EXIF:GPSLatitudeRef'] = latNum >= 0 ? 'N' : 'S';
      requestedChecks.push({
        label: 'exif.gpsLatitude',
        readKeys: ['GPS:GPSLatitude'],
        expected: latNum,
        mappedTags: ['EXIF:GPSLatitude'],
      });
    }
    if (edits.exif.gpsLongitude !== undefined && edits.exif.gpsLongitude !== '') {
      const lonNum = Number(edits.exif.gpsLongitude);
      if (!Number.isFinite(lonNum) || lonNum < -180 || lonNum > 180) {
        throw new AppError('GPS longitude must be between -180 and 180.', 400, 'INVALID_GPS');
      }
      writeMap['EXIF:GPSLongitude'] = Math.abs(lonNum);
      writeMap['EXIF:GPSLongitudeRef'] = lonNum >= 0 ? 'E' : 'W';
      requestedChecks.push({
        label: 'exif.gpsLongitude',
        readKeys: ['GPS:GPSLongitude'],
        expected: lonNum,
        mappedTags: ['EXIF:GPSLongitude'],
      });
    }
  }

  if (edits.iptc) {
    if (edits.iptc.creator !== undefined && !edits.authorCopyright?.creator) {
      addIptcTag('IPTC:By-line', edits.iptc.creator || null);
      requestedChecks.push({
        label: 'iptc.creator',
        readKeys: ['IPTC:By-line'],
        expected: edits.iptc.creator || null,
        mappedTags: ['IPTC:By-line'],
      });
    }
    if (edits.iptc.copyright !== undefined && !edits.authorCopyright?.copyright) {
      const val = edits.iptc.copyright || null;
      addIptcTag('IPTC:CopyrightNotice', val);
      writeMap['EXIF:Copyright'] = val;
      requestedChecks.push({
        label: 'iptc.copyright',
        readKeys: ['IPTC:CopyrightNotice', 'IFD0:Copyright'],
        expected: val,
        mappedTags: supportsIptc ? ['IPTC:CopyrightNotice', 'EXIF:Copyright'] : ['EXIF:Copyright'],
      });
    }
    if (edits.iptc.credit !== undefined) {
      addIptcTag('IPTC:Credit', edits.iptc.credit || null);
      requestedChecks.push({
        label: 'iptc.credit',
        readKeys: ['IPTC:Credit'],
        expected: edits.iptc.credit || null,
        mappedTags: ['IPTC:Credit'],
      });
    }
    if (edits.iptc.source !== undefined) {
      addIptcTag('IPTC:Source', edits.iptc.source || null);
      requestedChecks.push({
        label: 'iptc.source',
        readKeys: ['IPTC:Source'],
        expected: edits.iptc.source || null,
        mappedTags: ['IPTC:Source'],
      });
    }
    if (edits.iptc.caption !== undefined && !edits.content?.description) {
      addIptcTag('IPTC:Caption-Abstract', edits.iptc.caption || null);
      requestedChecks.push({
        label: 'iptc.caption',
        readKeys: ['IPTC:Caption-Abstract'],
        expected: edits.iptc.caption || null,
        mappedTags: ['IPTC:Caption-Abstract'],
      });
    }
    if (edits.iptc.keywords !== undefined && !edits.content?.keywords) {
      const clean = edits.iptc.keywords.map((s) => s.trim()).filter(Boolean);
      addIptcTag('IPTC:Keywords', clean.length > 0 ? clean : null);
      requestedChecks.push({
        label: 'iptc.keywords',
        readKeys: ['IPTC:Keywords'],
        expected: clean,
        mappedTags: ['IPTC:Keywords'],
        isKeywordList: true,
      });
    }
    if (edits.iptc.instructions !== undefined) {
      addIptcTag('IPTC:SpecialInstructions', edits.iptc.instructions || null);
      requestedChecks.push({
        label: 'iptc.instructions',
        readKeys: ['IPTC:SpecialInstructions'],
        expected: edits.iptc.instructions || null,
        mappedTags: ['IPTC:SpecialInstructions'],
      });
    }
  }

  if (edits.xmp) {
    if (edits.xmp.author !== undefined && !edits.authorCopyright?.creator) {
      const val = edits.xmp.author || null;
      writeMap['XMP:Creator'] = val;
      requestedChecks.push({
        label: 'xmp.author',
        readKeys: ['XMP-dc:Creator'],
        expected: val,
        mappedTags: ['XMP:Creator'],
      });
    }
    if (edits.xmp.title !== undefined && !edits.content?.title) {
      const val = edits.xmp.title || null;
      writeMap['XMP:Title'] = val;
      requestedChecks.push({
        label: 'xmp.title',
        readKeys: ['XMP-dc:Title'],
        expected: val,
        mappedTags: ['XMP:Title'],
      });
    }
    if (edits.xmp.description !== undefined && !edits.content?.description) {
      const val = edits.xmp.description || null;
      writeMap['XMP:Description'] = val;
      requestedChecks.push({
        label: 'xmp.description',
        readKeys: ['XMP-dc:Description'],
        expected: val,
        mappedTags: ['XMP:Description'],
      });
    }
    if (edits.xmp.rights !== undefined && !edits.authorCopyright?.copyright) {
      const val = edits.xmp.rights || null;
      writeMap['XMP:Rights'] = val;
      requestedChecks.push({
        label: 'xmp.rights',
        readKeys: ['XMP-dc:Rights'],
        expected: val,
        mappedTags: ['XMP:Rights'],
      });
    }
    if (edits.xmp.subject !== undefined && !edits.content?.keywords) {
      const clean = edits.xmp.subject.map((s) => s.trim()).filter(Boolean);
      writeMap['XMP:Subject'] = clean.length > 0 ? clean : null;
      requestedChecks.push({
        label: 'xmp.subject',
        readKeys: ['XMP-dc:Subject'],
        expected: clean,
        mappedTags: ['XMP:Subject'],
        isKeywordList: true,
      });
    }
  }

  if (Object.keys(writeMap).length === 0) {
    throw new AppError('No metadata fields provided to update.', 400, 'NO_METADATA_EDITS');
  }

  const { modifiedBuffer, plainTags, groupedTags } = await withTempFile(
    buffer,
    ext,
    async (tempPath) => {
      try {
        await exiftool.write(
          tempPath,
          writeMap as unknown as Record<string, string>,
          ['-overwrite_original'],
        );
      } catch (err) {
        throw new AppError(
          `Metadata write failed for ${validated.format.toUpperCase()}: ${err instanceof Error ? err.message : 'Unsupported tag or container.'}`,
          400,
          'METADATA_WRITE_FAILED',
        );
      }

      const [reRead, reReadGrouped, outBuf] = await Promise.all([
        exiftool.read(tempPath),
        exiftool.read(tempPath, ['-G1']),
        fs.readFile(tempPath),
      ]);
      return {
        modifiedBuffer: outBuf,
        plainTags: sanitizeRawTags(reRead),
        groupedTags: sanitizeRawTags(reReadGrouped),
      };
    },
  );

  const sharpMeta = await sharp(modifiedBuffer).metadata();
  const structuredAfter = buildStructuredMetadata(
    plainTags,
    groupedTags,
    validated.format,
    getMimeForFormat(validated.format),
    modifiedBuffer.length,
    sharpMeta.width ?? validated.width ?? 0,
    sharpMeta.height ?? validated.height ?? 0,
    Boolean(sharpMeta.icc),
  );

  const updatedFields: Array<{ field: string; value: unknown; mappedTags: string[] }> = [];
  const rejectedOrUnsupportedFields: Array<{ field: string; reason: string }> = [];

  for (const check of requestedChecks) {
    const actual = pickField(groupedTags, check.readKeys);

    // Handle intentional clearing / deletion
    const expectingClear =
      check.expected === null ||
      check.expected === '' ||
      (check.isKeywordList && Array.isArray(check.expected) && check.expected.length === 0);

    if (expectingClear) {
      if (actual === null || actual === undefined || actual === '') {
        updatedFields.push({ field: check.label, value: null, mappedTags: check.mappedTags });
      } else {
        rejectedOrUnsupportedFields.push({
          field: check.label,
          reason: `Could not clear "${check.label}" in ${validated.format.toUpperCase()} (remaining: ${String(actual)}).`,
        });
      }
      continue;
    }

    if (actual === null || actual === undefined || actual === '') {
      rejectedOrUnsupportedFields.push({
        field: check.label,
        reason: `${validated.format.toUpperCase()} did not persist ${check.mappedTags.join(' / ')} after verification.`,
      });
      continue;
    }

    if (check.label.startsWith('exif.gps')) {
      const actualNum = Number(actual);
      const expectedNum = Number(check.expected);
      if (Number.isFinite(actualNum) && Math.abs(actualNum - expectedNum) < 0.001) {
        updatedFields.push({ field: check.label, value: actual, mappedTags: check.mappedTags });
      } else {
        rejectedOrUnsupportedFields.push({
          field: check.label,
          reason: `Verified GPS value (${String(actual)}) did not match requested value.`,
        });
      }
      continue;
    }

    if (check.label === 'exif.orientation') {
      updatedFields.push({ field: check.label, value: actual, mappedTags: check.mappedTags });
      continue;
    }

    if (check.isNumeric) {
      if (Number(actual) === Number(check.expected)) {
        updatedFields.push({ field: check.label, value: Number(actual), mappedTags: check.mappedTags });
      } else {
        rejectedOrUnsupportedFields.push({
          field: check.label,
          reason: `Verified numeric value (${String(actual)}) differs from requested (${String(check.expected)}).`,
        });
      }
      continue;
    }

    if (check.isKeywordList) {
      const actualList = toKeywordArray(actual);
      const expectedList = toKeywordArray(check.expected);
      const match =
        actualList.length === expectedList.length &&
        expectedList.every((k, idx) => actualList[idx] === k);
      if (match) {
        updatedFields.push({ field: check.label, value: actualList, mappedTags: check.mappedTags });
      } else {
        rejectedOrUnsupportedFields.push({
          field: check.label,
          reason: `Persisted keywords [${actualList.join(', ')}] differ from requested [${expectedList.join(', ')}].`,
        });
      }
      continue;
    }

    const actualNorm = toTagComparable(actual);
    const expectedNorm = toTagComparable(check.expected);
    if (
      actualNorm === expectedNorm ||
      actualNorm.includes(expectedNorm) ||
      expectedNorm.includes(actualNorm)
    ) {
      updatedFields.push({ field: check.label, value: actual, mappedTags: check.mappedTags });
    } else {
      rejectedOrUnsupportedFields.push({
        field: check.label,
        reason: `Persisted value "${actualNorm}" differs from requested "${expectedNorm}".`,
      });
    }
  }

  return {
    buffer: modifiedBuffer,
    format: validated.format,
    mimeType: getMimeForFormat(validated.format),
    extension: ext,
    originalSize: buffer.length,
    outputSize: modifiedBuffer.length,
    verified: rejectedOrUnsupportedFields.length === 0,
    updatedFields,
    rejectedOrUnsupportedFields,
    formatNotes: structuredAfter.formatNotes,
    metadata: structuredAfter,
  };
}

export interface CleanMetadataOptions {
  removeAll?: boolean;
  removeExif?: boolean;
  removeIptc?: boolean;
  removeXmp?: boolean;
  removeGps?: boolean;
  removeCamera?: boolean;
  removePersonal?: boolean;
  preserveColorProfile?: boolean;
  preserveOrientation?: boolean;
}

export interface CleanMetadataResult {
  buffer: Buffer;
  format: string;
  mimeType: string;
  extension: string;
  originalSize: number;
  outputSize: number;
  dimensionsPreserved: boolean;
  pixelsModified: false;
  before: StructuredMetadata;
  after: StructuredMetadata;
  removedFields: string[];
  remainingFields: string[];
}

export async function cleanMetadata(
  buffer: Buffer,
  originalName: string,
  declaredMime: string | undefined,
  opts: CleanMetadataOptions,
): Promise<CleanMetadataResult> {
  const validated = await validateUploadedImage(buffer, originalName, declaredMime, [
    'jpeg',
    'png',
    'webp',
    'avif',
    'tiff',
    'gif',
  ]);

  const ext = getExtensionForFormat(validated.format);
  const before = await readMetadata(buffer, originalName, declaredMime);

  const args: string[] = ['-overwrite_original'];
  const removeAll =
    opts.removeAll ??
    (!opts.removeExif &&
      !opts.removeIptc &&
      !opts.removeXmp &&
      !opts.removeGps &&
      !opts.removeCamera &&
      !opts.removePersonal);

  if (removeAll) {
    args.push('-all=');
    const preserveTags: string[] = [];
    if (opts.preserveColorProfile ?? true) preserveTags.push('-ICC_Profile');
    if (opts.preserveOrientation ?? true) preserveTags.push('-Orientation');
    if (preserveTags.length > 0) {
      args.push('-TagsFromFile', '@', ...preserveTags);
    }
  } else {
    if (opts.removeExif) {
      args.push('-EXIF:all=');
      if (opts.preserveOrientation ?? true) {
        args.push('-TagsFromFile', '@', '-Orientation');
      }
    }
    if (opts.removeIptc) {
      args.push('-IPTC:all=');
    }
    if (opts.removeXmp) {
      args.push('-XMP:all=');
    }
    if (opts.removeGps) {
      args.push('-GPS:all=');
    }
    if (opts.removeCamera) {
      args.push(
        '-Make=',
        '-Model=',
        '-LensModel=',
        '-LensID=',
        '-Lens=',
        '-SerialNumber=',
        '-InternalSerialNumber=',
        '-ExposureTime=',
        '-FNumber=',
        '-ISO=',
        '-FocalLength=',
        '-Software=',
      );
    }
    if (opts.removePersonal) {
      args.push(
        '-GPS:all=',
        '-Artist=',
        '-Author=',
        '-Creator=',
        '-By-line=',
        '-Copyright=',
        '-CopyrightNotice=',
        '-Rights=',
        '-OwnerName=',
        '-CameraOwnerName=',
        '-XPAuthor=',
        '-Credit=',
      );
    }
  }

  const cleanedBuffer = await withTempFile(buffer, ext, async (tempPath) => {
    await exiftool.write(tempPath, {}, args);
    return fs.readFile(tempPath);
  });

  const after = await readMetadata(cleanedBuffer, originalName, declaredMime);
  const beforeMetaKeys = Object.keys(before.raw).filter((k) => !TECHNICAL_SYSTEM_KEYS.has(k));
  const afterMetaKeys = new Set(
    Object.keys(after.raw).filter((k) => !TECHNICAL_SYSTEM_KEYS.has(k)),
  );

  const removedFields = beforeMetaKeys.filter((k) => !afterMetaKeys.has(k));
  const remainingFields = Array.from(afterMetaKeys);

  return {
    buffer: cleanedBuffer,
    format: validated.format,
    mimeType: getMimeForFormat(validated.format),
    extension: ext,
    originalSize: buffer.length,
    outputSize: cleanedBuffer.length,
    dimensionsPreserved:
      before.dimensions.width === after.dimensions.width &&
      before.dimensions.height === after.dimensions.height,
    pixelsModified: false,
    before,
    after,
    removedFields,
    remainingFields,
  };
}
