import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { query } from './db.js';
import { badRequest, forbidden, unauthorized } from './errors.js';
import { log } from './logger.js';

const COOKIE = 'po_session';
// Used when the username doesn't exist, so a wrong username takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

export function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    display_name: u.display_name,
    roles: [u.is_creator && 'CREATOR', u.is_approver && 'APPROVER'].filter(Boolean),
  };
}

// PERMISSION CHECK #1 (401): every /api route except login goes through this.
// The user is re-read from the database on each request so role changes apply immediately.
export async function requireAuth(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next(unauthorized());
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    return next(unauthorized('Your session has expired. Please log in again.'));
  }
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [payload.sub]);
  if (!rows[0]) return next(unauthorized());
  req.user = rows[0];
  next();
}

// PERMISSION CHECK #2 (403): role gates.
export function requireRole(role) {
  return (req, res, next) => {
    const ok = role === 'APPROVER' ? req.user.is_approver : req.user.is_creator;
    if (!ok) return next(forbidden(role === 'APPROVER' ? 'Only approvers can do this.' : 'Only creators can do this.'));
    next();
  };
}

export const authRouter = express.Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again in a few minutes.' } });

authRouter.post('/login', loginLimiter, async (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!username || !password) throw badRequest('Enter your username and password.');

  const { rows } = await query('SELECT * FROM users WHERE lower(username) = $1', [username]);
  const user = rows[0];
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    log.warn('failed login', { reqId: req.id, username });
    throw unauthorized('Wrong username or password.');
  }

  const token = jwt.sign({ sub: user.id }, config.jwtSecret, { algorithm: 'HS256', expiresIn: `${config.sessionHours}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true, // not readable by page JavaScript
    sameSite: 'strict', // not sent on cross-site requests (CSRF protection)
    secure: config.isProduction,
    maxAge: config.sessionHours * 3600 * 1000,
  });
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'strict', secure: config.isProduction });
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});
