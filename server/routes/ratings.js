// Star ratings (1–5) and the leaderboard.
//
// Visitors don't have accounts, so each browser gets an anonymous random cookie; one rating per
// cookie per display per season, which the visitor can change. Clearing cookies would allow
// another vote, so each connection (IP) can add at most MAX_PER_IP ratings to a display.
import { db } from '../db.js';
import { currentSeason } from '../config.js';
import { visitorFromCookie, ensureVisitor } from '../visitor.js';
import { STATES } from '../fields.js';
import { hashIp } from '../auth.js';
import { clientKey } from '../util.js';
import { photoUrls } from '../images.js';

const MAX_PER_IP = 3;         // a household sharing one connection can still each rate
const PRIOR_WEIGHT = 3;       // leaderboard: every display starts with 3 imaginary votes…
const PRIOR_STARS = 3.5;      // …of 3.5 stars, so a handful of 5s can't beat a crowd of 4.8s
const LEADERBOARD_SIZE = 25;
const SECTION_SIZE = 8;         // leaderboard gallery: displays shown per state or suburb
const MAX_VISITS_PER_IP = 6;

/**
 * Map of display id → { avg, count, score } for a season. score is the leaderboard's weighted
 * average, so the map can rank displays exactly as the leaderboard does.
 */
export function ratingSummaries(season = currentSeason()) {
  const rows = db.prepare(`
    SELECT display_id, COUNT(*) AS count, AVG(stars) AS avg, SUM(stars) AS total FROM ratings WHERE season = ? GROUP BY display_id
  `).all(season);
  return new Map(rows.map((r) => [r.display_id, {
    avg: Math.round(r.avg * 10) / 10,
    count: r.count,
    score: Math.round(((PRIOR_WEIGHT * PRIOR_STARS + r.total) / (PRIOR_WEIGHT + r.count)) * 10000) / 10000,
  }]));
}

export function ratingSummary(displayId, season = currentSeason()) {
  const r = db.prepare('SELECT COUNT(*) AS count, AVG(stars) AS avg FROM ratings WHERE display_id = ? AND season = ?')
    .get(displayId, season);
  return { avg: r.count ? Math.round(r.avg * 10) / 10 : null, count: r.count };
}

export const NO_RATING = Object.freeze({ avg: null, count: 0 });

/** Map of display id → number of "I've been" visits for a season. */
export function visitCounts(season = currentSeason()) {
  const rows = db.prepare('SELECT display_id, COUNT(*) AS n FROM visits WHERE season = ? GROUP BY display_id').all(season);
  return new Map(rows.map((r) => [r.display_id, r.n]));
}

export function visitCount(displayId, season = currentSeason()) {
  return db.prepare('SELECT COUNT(*) AS n FROM visits WHERE display_id = ? AND season = ?').get(displayId, season).n;
}

/**
 * Rated displays for the season, best first, ranked by a weighted average (PRIOR_WEIGHT /
 * PRIOR_STARS above). Returns display rows with rating_count, rating_total and score added.
 */
export function rankedDisplays({ state, suburb, limit = LEADERBOARD_SIZE } = {}, season = currentSeason()) {
  const where = [`d.status = 'approved'`, 'd.season = ?'];
  const params = [season];
  if (state) { where.push('d.state = ?'); params.push(state); }
  if (suburb) { where.push('lower(d.suburb) = lower(?)'); params.push(suburb); }
  return db.prepare(`
    SELECT d.*, r.count AS rating_count, r.total AS rating_total,
           (? * ? + r.total) / (? + r.count) AS score
    FROM displays d
    JOIN (SELECT display_id, COUNT(*) AS count, SUM(stars) AS total FROM ratings WHERE season = ? GROUP BY display_id) r
      ON r.display_id = d.id
    WHERE ${where.join(' AND ')}
    ORDER BY score DESC, r.count DESC, d.created_at ASC
    LIMIT ?
  `).all(PRIOR_WEIGHT, PRIOR_STARS, PRIOR_WEIGHT, season, ...params, limit);
}

export const averageOf = (row) => Math.round((row.rating_total / row.rating_count) * 10) / 10;

export default async function ratingRoutes(app) {
  // The current visitor's own ratings and visits, so their stars and "I've been" show up again.
  app.get('/api/mine', async (request) => {
    const voter = visitorFromCookie(request);
    if (!voter) return { ratings: {}, visits: [] };
    const season = currentSeason();
    const ratings = db.prepare('SELECT display_id, stars FROM ratings WHERE voter_hash = ? AND season = ?').all(voter, season);
    const visits = db.prepare('SELECT display_id FROM visits WHERE voter_hash = ? AND season = ?').all(voter, season);
    return {
      ratings: Object.fromEntries(ratings.map((r) => [r.display_id, r.stars])),
      visits: visits.map((v) => v.display_id),
    };
  });

  // "I've been": one per visitor per display per season, and can be undone.
  const liveDisplay = (id, season) => db.prepare(`SELECT id FROM displays WHERE id = ? AND status = 'approved' AND season = ?`).get(id, season);
  app.post('/api/displays/:id/visit', {
    config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
  }, async (request, reply) => {
    const id = Number(request.params.id);
    const season = currentSeason();
    if (!liveDisplay(id, season)) return reply.code(404).send({ error: 'That display isn’t on the map.' });
    const voter = ensureVisitor(request, reply);
    const ipHash = hashIp(clientKey(request));
    const already = db.prepare('SELECT 1 FROM visits WHERE display_id = ? AND season = ? AND voter_hash = ?').get(id, season, voter);
    if (!already) {
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM visits WHERE display_id = ? AND season = ? AND ip_hash = ?').get(id, season, ipHash);
      if (n >= MAX_VISITS_PER_IP) return reply.code(429).send({ error: 'We’ve already counted the visits from your connection.' });
      db.prepare('INSERT INTO visits (display_id, season, voter_hash, ip_hash, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, season, voter, ipHash, Date.now());
    }
    return { visited: true, count: visitCount(id, season) };
  });

  app.delete('/api/displays/:id/visit', {
    config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
  }, async (request) => {
    const id = Number(request.params.id);
    const season = currentSeason();
    const voter = visitorFromCookie(request);
    if (voter) db.prepare('DELETE FROM visits WHERE display_id = ? AND season = ? AND voter_hash = ?').run(id, season, voter);
    return { visited: false, count: visitCount(id, season) };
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

    const ipHash = hashIp(clientKey(request));
    if (display.relationship === 'owner' && display.submitter_hash === ipHash) {
      return reply.code(403).send({ error: 'You can’t rate your own display.' });
    }

    const voter = ensureVisitor(request, reply);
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

  app.get('/api/leaderboard', async (request, reply) => {
    const state = String(request.query.state || '').toUpperCase();
    const suburb = String(request.query.suburb || '').trim().slice(0, 60);
    if (state && !STATES.includes(state)) return reply.code(400).send({ error: 'Unknown state.' });
    const entry = (row, i) => ({
      rank: i + 1,
      id: row.id,
      title: row.title,
      suburb: row.suburb,
      state: row.state,
      photo: photoUrls(row),
      rating: { avg: averageOf(row), count: row.rating_count },
    });
    // Gallery sections: the best few in each state (all of Australia), or each suburb (one state).
    let sections = [];
    if (!suburb) {
      const key = state ? 'suburb' : 'state';
      const groups = new Map();
      for (const row of rankedDisplays({ state, limit: 2000 })) {
        if (!row[key]) continue;
        if (!groups.has(row[key])) groups.set(row[key], []);
        const list = groups.get(row[key]);
        if (list.length < SECTION_SIZE) list.push(row);
      }
      sections = [...groups].map(([name, list]) => ({ name, state: state || name, entries: list.map(entry) }));
    }
    reply.header('Cache-Control', 'public, max-age=60');
    return {
      season: currentSeason(),
      state: state || null,
      suburb: suburb || null,
      entries: rankedDisplays({ state, suburb }).map(entry),
      sections,
    };
  });
}
