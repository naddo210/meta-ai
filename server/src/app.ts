import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import sharp from 'sharp';
import { env } from './config/env.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiRouter } from './routes/api.routes.js';

sharp.cache(false);
sharp.concurrency(2);

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const allowedOrigins = env.clientOrigin
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);

  const isAllowedOrigin = (origin: string): boolean => {
    if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      return true;
    }
    return allowedOrigins.some((pattern) => {
      if (!pattern.includes('*')) return false;
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-zA-Z0-9-]+');
      return new RegExp(`^${escaped}$`).test(origin);
    });
  };

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || isAllowedOrigin(origin)) {
          cb(null, true);
          return;
        }
        if (env.nodeEnv === 'development' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
          cb(null, true);
          return;
        }
        cb(null, false);
      },
      exposedHeaders: ['Content-Disposition', 'X-PixelForge-Result'],
      methods: ['GET', 'POST', 'OPTIONS'],
    }),
  );

  app.use(express.json({ limit: '6mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.get('/', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'pixelforge-api',
      health: '/api/health',
    });
  });

  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api', apiRateLimiter, apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
