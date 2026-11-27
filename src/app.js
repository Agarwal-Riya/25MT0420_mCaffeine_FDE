import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';
import { authRouter } from './auth.js';
import { posRouter } from './routes/pos.js';
import { errorHandler, notFound, requestContext } from './errors.js';
import { log } from './logger.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind Render's proxy: needed for correct client IPs in rate limiting
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(requestContext);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // OK only when the app is up AND the database answers. 503 otherwise, so uptime monitors notice.
  app.get('/health', async (req, res) => {
    const started = Date.now();
    try {
      await Promise.race([
        pool.query('SELECT 1'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('database did not answer within 3 s')), 3000)),
      ]);
      res.json({ status: 'ok', database: 'ok', db_ms: Date.now() - started, time: new Date().toISOString() });
    } catch (err) {
      log.error('health check failed', { reqId: req.id, error: err.message });
      res.status(503).json({ status: 'error', database: 'unreachable', time: new Date().toISOString() });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/pos', posRouter);
  app.use('/api', (req, res, next) => next(notFound('No such API endpoint.')));

  app.use(express.static(path.join(here, '..', 'public'), { maxAge: '1h' }));

  app.use(errorHandler);
  return app;
}
