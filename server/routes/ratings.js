// Star ratings (1–5) and the leaderboard.
//
// Visitors don't have accounts, so each browser gets an anonymous random cookie; one rating per
// cookie per display per season, which the visitor can change. Clearing cookies would allow
// another vote, so each connection (IP) can add at most MAX_PER_IP ratings to a display.
import crypto from 'node:crypto';
import { db } from '../db.js';
import { config, currentSeason } from '../config.js';
import { STATES } from '../fields.js';
import { hashIp } from '../auth.js';
import { clientIp } from '../util.js';
import { photoUrls } from '../images.js';

const VOTER_COOKIE = 'ldu_voter';
const MAX_PER_IP = 3;         // a household sharing one connection can still each rate
const PRIOR_WEIGHT = 3;       // leaderboard: every display starts with 3 imaginary votes…
const PRIOR_STARS = 3.5;      // …of 3.5 stars, so a handful of 5s can't beat a crowd of 4.8s
const LEADERBOARD_SIZE = 25;

const voterHash = (token) => crypto.createHmac('sha256', config.ipHashSalt).update(`voter:${token}`).digest('hex').slice(0, 32);

function voterFromCookie(request) {
  const token = request.cookies?.[VOTER_COOKIE];
  return typeof token === 'string' && /^[A-Za-z0-9_-]{22}$/.test(token) ? voterHash(token) : null;
}

function ensureVoter(request, reply) {
  const existing = voterFromCookie(request);
  if (existing) return existing;
  const token = crypto.randomBytes(16).toString('base64url');
  reply.setCookie(VOTER_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    maxAge: 60 * 60 * 24 * 400,
  });
  return voterHash(token);
}

/** Map of display id → { avg, count } for a season. */
export function ratingSummaries(season = currentSeason()) {
  const rows = db.prepare(`
    SELECT display_id, COUNT(*) AS count, AVG(stars) AS avg FROM ratings WHERE season = ? GROUP BY display_id
  `).all(season);
  return new Map(rows.map((r) => [r.display_id, { avg: Math.round(r.avg * 10) / 10, count: r.count }]));
}

export function ratingSummary(displayId, season = currentSeason()) {
  const r = db.prepare('SELECT COUNT(*) AS count, AVG(stars) AS avg FROM ratings WHERE display_id = ? AND season = ?')
    .get(displayId, season);
  return { avg: r.count ? Math.round(r.avg * 10) / 10 : null, count: r.count };
}

export const NO_RATING = Object.freeze({ avg: null, count: 0 });

export default async function ratingRoutes(app) {
  // The current visitor's own ratings, so the stars they picked show up again.
  app.get('/api/ratings/mine', async (request) => {
    const voter = voterFromCookie(request);
    if (!voter) return { ratings: {} };
    const rows = db.prepare('SELECT display_id, stars FROM ratings WHERE voter_hash = ? AND season = ?')
      .all(voter, currentSeason());
    return { ratings: Object.fromEntries(rows.map((r) => [r.display_id, r.stars])) };
  });

  app.post('/api/displays/:id/rating', {
    config: { rateLimit: { max: 40, timeWindow: '1 hour' } },
    schema: {
      body: {
        type: 'object',
        required: ['stars'],
        additionalProperties: false,
        properties: { stars: { type: 'integer', minimum: 1, maximum: 5 } },
      },
    },
  }, async (request, reply) => {
    const id = Number(request.params.id);
    const season = currentSeason();
    const display = db.prepare(`SELECT id, relationship, submitter_hash FROM displays WHERE id = ? AND status = 'approved' AND season = ?`)
      .get(id, season);
    if (!display) return reply.code(404).send({ error: 'That display isn’t on the map.' });

    const ipHash = hashIp(clientIp(request));
    if (display.relationship === 'owner' && display.submitter_hash === ipHash) {
      return reply.code(403).send({ error: 'You can’t rate your own display.' });
    }

    const voter = ensureVoter(request, reply);
    const now = Date.now();
    const existing = db.prepare('SELECT id FROM ratings WHERE display_id = ? AND season = ? AND voter_hash = ?')
      .get(id, season, voter);
    if (existing) {
      db.prepare('UPDATE ratings SET stars = ?, updated_at = ? WHERE id = ?').run(request.body.stars, now, existing.id);
    } else {
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM ratings WHERE display_id = ? AND season = ? AND ip_hash = ?')
        .get(id, season, ipHash);
      if (n >= MAX_PER_IP) {
        return reply.code(429).send({ error: 'This display already has the most ratings we take from one connection.' });
      }
      db.prepare(`
        INSERT INTO ratings (display_id, season, voter_hash, ip_hash, stars, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, season, voter, ipHash, request.body.stars, now, now);
    }
    return { stars: request.body.stars, rating: ratingSummary(id, season) };
  });

  // Ranked by a weighted average (see PRIOR_WEIGHT / PRIOR_STARS above).
  app.get('/api/leaderboard', async (request, reply) => {
    const season = currentSeason();
    const state = String(request.query.state || '').toUpperCase();
    if (state && !STATES.includes(state)) return reply.code(400).send({ error: 'Unknown state.' });

    const rows = db.prepare(`
      SELECT d.*, r.count AS rating_count, r.total AS rating_total,
             (? * ? + r.total) / (? + r.count) AS score
      FROM displays d
      JOIN (SELECT display_id, COUNT(*) AS count, SUM(stars) AS total FROM ratings WHERE season = ? GROUP BY display_id) r
        ON r.display_id = d.id
      WHERE d.status = 'approved' AND d.season = ? ${state ? 'AND d.state = ?' : ''}
      ORDER BY score DESC, r.count DESC, d.created_at ASC
      LIMIT ?
    `).all(PRIOR_WEIGHT, PRIOR_STARS, PRIOR_WEIGHT, season, season, ...(state ? [state] : []), LEADERBOARD_SIZE);

    reply.header('Cache-Control', 'public, max-age=60');
    return {
      season,
      state: state || null,
      entries: rows.map((row, i) => ({
        rank: i + 1,
        id: row.id,
        title: row.title,
        suburb: row.suburb,
        state: row.state,
        photo: photoUrls(row),
        rating: { avg: Math.round((row.rating_total / row.rating_count) * 10) / 10, count: row.rating_count },
      })),
    };
  });
}
