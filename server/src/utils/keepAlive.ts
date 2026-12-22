import { env } from '../config/env.js';

export function startKeepAliveSchedule(): () => void {
  const baseUrl = (env.keepAliveUrl || process.env.RENDER_EXTERNAL_URL || '')
    .trim()
    .replace(/\/$/, '');

  if (!baseUrl || env.nodeEnv === 'test') {
    return () => undefined;
  }

  const targetUrl = baseUrl.endsWith('/api/health') ? baseUrl : `${baseUrl}/api/health`;
  const intervalMs = env.keepAliveIntervalMs;

  const ping = async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      const res = await fetch(targetUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: { 'User-Agent': 'PixelForge-KeepAlive/1.0' },
      });
      clearTimeout(timeout);
      if (!res.ok) {
        console.warn(`[PixelForge KeepAlive] Ping ${targetUrl} returned HTTP ${res.status}`);
      }
    } catch (err) {
      console.warn(
        `[PixelForge KeepAlive] Ping error:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  console.log(
    `[PixelForge KeepAlive] Scheduled every ${Math.round(intervalMs / 60_000)}m -> ${targetUrl}`,
  );
  const timer = setInterval(() => {
    void ping();
  }, intervalMs);
  timer.unref();

  return () => clearInterval(timer);
}
