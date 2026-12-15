import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { processingPool } from '../workers/concurrencyPool.js';

export function healthController(_req: Request, res: Response): void {
  res.json({
    status: 'ok',
    service: 'pixelforge-api',
    timestamp: new Date().toISOString(),
    limits: {
      maxFileSizeMb: env.maxFileSizeMb,
      maxBulkFiles: env.maxBulkFiles,
      maxConcurrentJobs: env.maxConcurrentJobs,
    },
    pool: processingPool.stats,
  });
}
