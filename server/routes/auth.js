import { db } from '../db.js';
import {
  authenticate, createSession, destroySession, destroyOtherSessions, cookieOptions, requireUser,
  verifyPassword, hashPassword, validatePassword, SESSION_COOKIE,
} from '../auth.js';

export default async function authRoutes(app) {
  app.post('/api/auth/login', {
    config: { rateLimit: { max: 8, timeWindow: '15 minutes' } },
    schema: {
      body: {
        type: 'object',
        required: ['email', 'password'],
        properties: { email: { type: 'string', maxLength: 254 }, password: { type: 'string', maxLength: 200 } },
      },
    },
  }, async (request, reply) => {
    const user = await authenticate(request.body.email, request.body.password);
    if (!user) return reply.code(401).send({ error: 'That email and password don’t match an account.' });

    const { token, expiresAt } = createSession(user.id);
    reply.setCookie(SESSION_COOKIE, token, cookieOptions(expiresAt));
    return { user: { id: user.id, email: user.email, role: user.role } };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    destroySession(request.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, cookieOptions());
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireUser }, async (request) => {
    const { id, email, role } = request.user;
    return { user: { id, email, role } };
  });

  app.post('/api/auth/password', {
    preHandler: requireUser,
    config: { rateLimit: { max: 8, timeWindow: '15 minutes' } },
    schema: {
      body: {
        type: 'object',
        required: ['currentPassword', 'newPassword'],
        properties: { currentPassword: { type: 'string', maxLength: 200 }, newPassword: { type: 'string', maxLength: 200 } },
      },
    },
  }, async (request, reply) => {
    const { currentPassword, newPassword } = request.body;
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(request.user.id);
    if (!(await verifyPassword(currentPassword, row.password_hash))) {
      return reply.code(400).send({ error: 'Your current password is incorrect.', field: 'currentPassword' });
    }
    const problem = validatePassword(newPassword);
    if (problem) return reply.code(400).send({ error: problem, field: 'newPassword' });

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(newPassword), request.user.id);
    destroyOtherSessions(request.user.id, request.user.sessionId);
    return { ok: true };
  });
}
