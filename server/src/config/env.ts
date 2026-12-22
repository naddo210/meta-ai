import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

const toInt = (val: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(val ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const env = {
  port: toInt(process.env.PORT, 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  maxFileSizeMb: toInt(process.env.MAX_FILE_SIZE_MB, 25),
  get maxFileSizeBytes() {
    return this.maxFileSizeMb * 1024 * 1024;
  },
  maxBulkFiles: toInt(process.env.MAX_BULK_FILES, 30),
  maxConcurrentJobs: toInt(process.env.MAX_CONCURRENT_JOBS, 3),
  processingTimeoutMs: toInt(process.env.PROCESSING_TIMEOUT_MS, 30_000),
  rateLimitWindowMs: toInt(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
  rateLimitMaxRequests: toInt(process.env.RATE_LIMIT_MAX_REQUESTS, 120),
  tmpTtlMs: toInt(process.env.TMP_TTL_MS, 300_000),
  keepAliveUrl: process.env.KEEP_ALIVE_URL?.trim() || '',
  keepAliveIntervalMs: toInt(process.env.KEEP_ALIVE_INTERVAL_MS, 600_000),
  tmpDir: path.resolve(process.cwd(), 'tmp'),
  openAiApiKey: process.env.OPENAI_API_KEY?.trim() || '',
  openAiAltModel: process.env.OPENAI_ALT_MODEL?.trim() || 'gpt-4o-mini',
};
