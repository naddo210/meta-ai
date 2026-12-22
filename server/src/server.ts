import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeExifTool } from './services/metadata/metadata.service.js';
import { startKeepAliveSchedule } from './utils/keepAlive.js';
import { ensureTmpDir, startTempCleanupSchedule } from './utils/tempFiles.js';

async function start() {
  await ensureTmpDir();
  const stopSweep = startTempCleanupSchedule();
  const stopKeepAlive = startKeepAliveSchedule();
  const app = createApp();

  const server = app.listen(env.port, '0.0.0.0', () => {
    console.log(`PixelForge API listening on http://0.0.0.0:${env.port}`);
  });

  // Render proxy recommends >= 65s keepAliveTimeout to prevent 502 race conditions
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const shutdown = async () => {
    stopSweep();
    stopKeepAlive();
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
