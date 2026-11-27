import { config } from './config.js';
import { createApp } from './app.js';
import { pool } from './db.js';
import { log } from './logger.js';

const app = createApp();
const server = app.listen(config.port, () => {
  log.info('server started', { port: config.port, env: process.env.NODE_ENV || 'development', storage: config.storageDriver });
});

process.on('unhandledRejection', (err) => log.error('unhandled rejection', { error: err?.message, stack: err?.stack }));

function shutdown(signal) {
  log.info('shutting down', { signal });
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
