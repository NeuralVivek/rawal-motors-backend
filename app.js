import express from 'express';
import { getStorageMode } from './config/db.js';
import { UPLOAD_DIR } from './config/paths.js';
import { adminRouter } from './routes/admin.js';
import { publicRouter } from './routes/public.js';

function getAllowedOrigins() {
  const configured = (process.env.FRONTEND_URL || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const defaults = ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:5173'];
  return new Set([...configured, ...defaults]);
}

function isLocalDevelopmentOrigin(origin) {
  return /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin);
}

export function mountBackendRoutes(app) {
  const allowedOrigins = getAllowedOrigins();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // Origin-allowlist CORS middleware for decoupled frontend/backend hosting
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (allowedOrigins.has(origin) || isLocalDevelopmentOrigin(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/uploads', express.static(UPLOAD_DIR));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, storage: getStorageMode() });
  });

  app.use('/api', publicRouter);
  app.use('/api/admin', adminRouter);
  app.use((error, _req, res, next) => {
    if (error?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request body exceeds the allowed size.' });
      return;
    }
    next(error);
  });
}

export function createBackendApp() {
  const app = express();
  mountBackendRoutes(app);
  return app;
}
