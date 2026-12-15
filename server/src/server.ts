import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeExifTool } from './services/metadata/metadata.service.js';
import { ensureTmpDir, startTempCleanupSchedule } from './utils/tempFiles.js';

async function start() {
  await ensureTmpDir();
  const stopSweep = startTempCleanupSchedule();
  const app = createApp();

  const server = app.listen(env.port, () => {
    console.log(`PixelForge API listening on http://localhost:${env.port}`);
  });

  const shutdown = async () => {
    stopSweep();
    server.close(async () => {
      await closeExifTool().catch(() => undefined);
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start PixelForge API:', err);
  process.exit(1);
});
