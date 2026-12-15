import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';

export async function ensureTmpDir(): Promise<void> {
  await fs.mkdir(env.tmpDir, { recursive: true });
}

export async function withTempFile<T>(
  buffer: Buffer,
  extension: string,
  fn: (tempPath: string) => Promise<T>,
): Promise<T> {
  await ensureTmpDir();
  const safeExt = extension.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
  const tempPath = path.join(env.tmpDir, `${crypto.randomUUID()}.${safeExt}`);
  await fs.writeFile(tempPath, buffer);
  try {
    return await fn(tempPath);
  } finally {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
  }
}

export async function sweepExpiredTempFiles(): Promise<number> {
  try {
    await ensureTmpDir();
    const entries = await fs.readdir(env.tmpDir, { withFileTypes: true });
    const now = Date.now();
    let deleted = 0;

    await Promise.all(
      entries.map(async (entry) => {
        const fullPath = path.join(env.tmpDir, entry.name);
        try {
          const stat = await fs.stat(fullPath);
          if (now - stat.mtimeMs > env.tmpTtlMs) {
            await fs.rm(fullPath, { recursive: true, force: true });
            deleted += 1;
          }
        } catch {
          // Ignore races when another handler deletes the file first.
        }
      }),
    );

    return deleted;
  } catch {
    return 0;
  }
}

export function startTempCleanupSchedule(): () => void {
  void sweepExpiredTempFiles();
  const timer = setInterval(() => {
    void sweepExpiredTempFiles();
  }, Math.min(env.tmpTtlMs, 60_000));
  timer.unref();
  return () => clearInterval(timer);
}
