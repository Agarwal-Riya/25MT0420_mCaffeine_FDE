import crypto from 'node:crypto';
import multer from 'multer';
import { log } from './logger.js';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const unauthorized = (msg = 'Please log in.') => new HttpError(401, msg);
export const forbidden = (msg = 'You are not allowed to do this.') => new HttpError(403, msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, msg);
export const conflict = (msg, details) => new HttpError(409, msg, details);
export const badRequest = (msg, details) => new HttpError(400, msg, details);

// Gives each request an id so a user-facing error ("reference abc123") can be matched to a log line.
export function requestContext(req, res, next) {
  req.id = crypto.randomUUID().slice(0, 8);
  res.setHeader('X-Request-Id', req.id);
  const start = Date.now();
  res.on('finish', () => {
    if (req.path === '/health' && res.statusCode === 200) return; // keep uptime pings out of the logs
    log.info('request', {
      reqId: req.id,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      ms: Date.now() - start,
      userId: req.user?.id,
    });
  });
  next();
}

// Final error handler: users get a short friendly message, never a stack trace.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    if (err.status >= 500) log.error(err.message, { reqId: req.id });
    return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'The PDF is larger than 5 MB.' : 'The upload could not be processed.';
    return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: msg });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request body is not valid JSON.' });
  }
  const dbDown = ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '57P03', '53300'].includes(err?.code)
    || /timeout exceeded when trying to connect|Connection terminated/i.test(err?.message || '');
  log.error(dbDown ? 'database unavailable' : 'unhandled error', {
    reqId: req.id,
    method: req.method,
    path: req.originalUrl.split('?')[0],
    error: err?.message,
    code: err?.code,
    stack: err?.stack,
  });
  if (dbDown) {
    return res.status(503).json({ error: `The database is not reachable right now. Please try again in a minute (reference ${req.id}).` });
  }
  res.status(500).json({ error: `Something went wrong on our side. Please try again; if it keeps happening, quote reference ${req.id}.` });
}
