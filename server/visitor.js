// Anonymous visitor identity for ratings and "I've been" visits. Visitors don't have accounts,
// so each browser gets a random cookie; only a keyed hash of it is ever stored.
import crypto from 'node:crypto';
import { config } from './config.js';

const COOKIE = 'ldu_voter';

const hashToken = (token) => crypto.createHmac('sha256', config.ipHashSalt).update(`voter:${token}`).digest('hex').slice(0, 32);

/** The visitor's hash if they have a cookie, else null. */
export function visitorFromCookie(request) {
  const token = request.cookies?.[COOKIE];
  return typeof token === 'string' && /^[A-Za-z0-9_-]{22}$/.test(token) ? hashToken(token) : null;
}

/** The visitor's hash, giving them a cookie first if they don't have one. */
export function ensureVisitor(request, reply) {
  const existing = visitorFromCookie(request);
  if (existing) return existing;
  const token = crypto.randomBytes(16).toString('base64url');
  reply.setCookie(COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    maxAge: 60 * 60 * 24 * 400,
  });
  return hashToken(token);
}
