import path from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import fastifyRateLimit from '@fastify/rate-limit';
import { config, root, uploadsDir } from './config.js';
import { clientKey } from './util.js';
import { purgeExpiredSessions } from './auth.js';
import { purgeGeocodeCache } from './geo.js';
import publicRoutes from './routes/public.js';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import ratingRoutes from './routes/ratings.js';
import pageRoutes from './routes/pages.js';
import editRoutes from './routes/edit.js';
import { publicStreetRoutes, adminStreetRoutes } from './routes/streets.js';
import { publicGameRoutes, adminGameRoutes } from './routes/games.js';
import { syncAutoStreets } from './streets.js';

function tileOrigin(url) {
  // https://tiles.stadiamaps.com/tiles/... -> https://tiles.stadiamaps.com ; {s}.host -> *.host
  const m = url.match(/^(https:\/\/)([^/]+)/);
  return m ? m[1] + m[2].replace(/\{s\}/, '*') : '';
}

// Self-hosted Umami analytics: its script, and where it sends page views.
const ANALYTICS = 'https://analytics.forcequit.xyz';

const CSP = [
  "default-src 'self'",
  `script-src 'self' https://challenges.cloudflare.com ${ANALYTICS}`,
  "frame-src https://challenges.cloudflare.com",
  `img-src 'self' data: blob: ${tileOrigin(config.tiles.url)}${config.r2.mediaUrl ? ` ${new URL(config.r2.mediaUrl).origin}` : ''}`,
  // Leaflet positions tiles and markers with inline style attributes.
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  `connect-src 'self' ${ANALYTICS}`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function allowedOrigin(origin) {
  if (origin === config.publicOrigin) return true;
  if (!config.isProd && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

export async function buildApp(opts = {}) {
  const app = Fastify({
    // In production, log only warnings and errors: pm2 doesn't rotate logs, and a line per request
    // over the Christmas rush would fill the disk.
    logger: opts.logger ?? { level: config.isProd ? 'warn' : 'debug' },
    disableRequestLogging: config.isProd,
    bodyLimit: 64 * 1024,
    trustProxy: '127.0.0.1',
  });

  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, {
    limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1, fields: 40, fieldSize: 4096 },
  });
  await app.register(fastifyRateLimit, {
    global: false,
    keyGenerator: clientKey,
    // The plugin throws whatever this returns, and the error handler below sends err.message.
    errorResponseBuilder: (request, context) => Object.assign(
      new Error('Too many attempts. Wait a few minutes, then try again.'),
      { statusCode: context.statusCode || 429 },
    ),
  });

  app.addHook('onRequest', async (request, reply) => {
    // Cross-site request protection for everything that changes data.
    if (UNSAFE_METHODS.has(request.method) && request.url.startsWith('/api/')) {
      const origin = request.headers.origin;
      if (!origin || !allowedOrigin(origin)) {
        return reply.code(403).send({ error: 'Request blocked: unexpected origin.' });
      }
    }
  });

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    if (config.secureCookies) reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (request.url.startsWith('/api/') && !reply.getHeader('Cache-Control')) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });

  app.setErrorHandler((err, request, reply) => {
    if (err.validation) {
      return reply.code(400).send({ error: 'Some fields are missing or invalid.' });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.message });
    }
    request.log.error({ err }, 'request failed');
    return reply.code(500).send({ error: 'Something went wrong on our side. Try again shortly.' });
  });

  await app.register(publicRoutes);
  await app.register(authRoutes);
  await app.register(adminRoutes);
  await app.register(ratingRoutes);
  await app.register(pageRoutes);
  await app.register(editRoutes);
  await app.register(publicStreetRoutes);
  await app.register(adminStreetRoutes);
  await app.register(publicGameRoutes);
  await app.register(adminGameRoutes);
  app.addHook('onReady', async () => syncAutoStreets(app.log));

  // ---- Static files ----
  await app.register(fastifyStatic, {
    root: path.join(root, 'public'),
    prefix: '/',
    redirect: true,
    // max-age=0 + ETag: browsers check back each time (a cheap 304 when nothing changed), so an
    // update is picked up straight away instead of old JS lingering for an hour.
    cacheControl: true,
    maxAge: 0,
  });
  await app.register(fastifyStatic, {
    root: uploadsDir,
    prefix: '/uploads/',
    decorateReply: false,
    immutable: true,
    maxAge: '365d',
  });
  const vendor = {
    '/vendor/leaflet/': 'node_modules/leaflet/dist',
    '/vendor/markercluster/': 'node_modules/leaflet.markercluster/dist',
    '/vendor/fonts/': 'node_modules/@fontsource-variable/bricolage-grotesque',
    '/vendor/world/': 'node_modules/world-atlas', // Natural Earth land outlines for the Santa Tracker
  };
  for (const [prefix, dir] of Object.entries(vendor)) {
    await app.register(fastifyStatic, {
      root: path.join(root, dir),
      prefix,
      decorateReply: false,
      maxAge: config.isProd ? '7d' : 0,
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found.' });
    return reply.code(404).type('text/html').sendFile('404.html');
  });

  const housekeeping = () => { purgeExpiredSessions(); purgeGeocodeCache(); };
  housekeeping();
  const timer = setInterval(housekeeping, 6 * 60 * 60 * 1000);
  timer.unref();

  return app;
}
