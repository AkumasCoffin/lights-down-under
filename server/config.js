import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// .env wins over variables inherited from whoever started the app (pm2 passes on the shell's
// environment), so a stray PORT or HOST in an admin's shell can't change where the app listens.
try {
  Object.assign(process.env, parseEnv(fs.readFileSync(path.join(root, '.env'), 'utf8')));
} catch {
  // no .env file – rely on real environment variables
}

const env = process.env;
const publicUrl = (env.PUBLIC_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, '');

export const config = {
  root,
  host: env.HOST || '127.0.0.1',
  port: Number(env.PORT || 3000),
  publicUrl,
  publicOrigin: new URL(publicUrl).origin,
  secureCookies: publicUrl.startsWith('https://'),
  isProd: env.NODE_ENV === 'production',
  dataDir: path.resolve(root, env.DATA_DIR || 'data'),
  // Only trust CF-Connecting-IP when the app is reachable solely through cloudflared.
  trustCloudflare: env.TRUST_CLOUDFLARE !== 'false',
  // Addresses cloudflared connects from. CF-Connecting-IP is only believed from these, so nobody
  // else who can reach the port can fake their IP. Add the tunnel machine's IP if it runs elsewhere.
  trustedProxies: new Set((env.TRUSTED_PROXIES || '127.0.0.1,::1').split(',').map((s) => s.trim()).filter(Boolean)),
  turnstileSiteKey: env.TURNSTILE_SITE_KEY || '',
  turnstileSecret: env.TURNSTILE_SECRET || '',
  ipHashSalt: env.IP_HASH_SALT || 'dev-only-salt',
  maxUploadMb: Number(env.MAX_UPLOAD_MB || 15),
  // Map tiles. Default is OpenStreetMap's standard tiles darkened in CSS (no key needed).
  // For production, use a provider meant for app traffic – see README "Map tiles".
  tiles: {
    url: env.TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: env.TILE_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    // "invert" darkens a light map style in CSS; "tint" just shifts an already-dark style toward blue.
    style: env.TILE_STYLE || 'invert',
    maxZoom: Number(env.TILE_MAX_ZOOM || 19),
  },
  sessionDays: Number(env.SESSION_DAYS || 14),
  // Email (SMTP) for owners' edit links. Without SMTP_HOST, the email option is hidden.
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true' || env.SMTP_PORT === '465',
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || '',
  },
  // Shown on /privacy and /terms: general help (lost edit links, questions), and legal matters
  // (privacy requests, takedowns, complaints).
  contactEmail: env.CONTACT_EMAIL || 'contact@forcequit.xyz',
  legalEmail: env.LEGAL_EMAIL || 'legal@forcequit.xyz',
  // Photo storage in Cloudflare R2 (optional). Without these, photos are stored in data/uploads.
  r2: {
    accountId: env.R2_ACCOUNT_ID || '',
    accessKeyId: env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: env.R2_SECRET_ACCESS_KEY || '',
    bucket: env.R2_BUCKET || '',
    mediaUrl: (env.MEDIA_URL || '').replace(/\/$/, ''),
  },
};

export const uploadsDir = path.join(config.dataDir, 'uploads');

/**
 * A "season" is a summer: displays submitted from July 2026 to June 2027 belong to season 2026.
 * The public map only shows the current season, so last year's houses don't linger.
 */
export function currentSeason(date = new Date()) {
  return date.getMonth() >= 6 ? date.getFullYear() : date.getFullYear() - 1;
}

// Rough bounding box for Australia including Tasmania and Lord Howe Island.
export const AU_BOUNDS = { minLat: -44.5, maxLat: -9, minLng: 112, maxLng: 160 };

export function inAustralia(lat, lng) {
  return lat >= AU_BOUNDS.minLat && lat <= AU_BOUNDS.maxLat && lng >= AU_BOUNDS.minLng && lng <= AU_BOUNDS.maxLng;
}
