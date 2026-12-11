// The games leaderboard. Scores live in each player's browser; joining the leaderboard copies them
// here under a username, and keeps them in step from then on.
//
// There are no passwords. Joining gives the player a code (like 7KQ2-M9XD-4RTW-HB3P) that proves
// who they are, so they can link another device or get their scores back after clearing their
// browser. Only a keyed hash of the code is stored, so a copy of the database can't be used to
// take over players. The code can be emailed to the player; the email address isn't kept.
import crypto from 'node:crypto';
import { db, transaction } from './db.js';
import { config } from './config.js';

// The games, how many levels each has, and the most a level can sensibly score. Scores outside
// these limits are refused: they can only come from someone editing their browser storage.
export const GAMES = {
  street: { name: 'Light Up the Street', levels: 5, maxScore: 100 },
  dash: { name: 'Summer Christmas Dash', levels: 6, maxScore: 60000 },
  fire: { name: 'Santa’s Fire Truck Run', levels: 3, maxScore: 200000 },
};
// What each level is called in the game, for the per-level boards. (Keep in step with the games.)
const LEVEL_NAMES = {
  street: ['Practice Lane', 'Holly Street', 'Tinsel Crescent', 'Reindeer Road', 'Mistletoe Way'],
  dash: ['Shazza’s Street', 'Cul-de-sac Rooftops', 'Main Street at Sunset', 'Christmas Eve', 'Caravan Park by the Beach', 'Town Centre at Midnight'],
  fire: ['Dusty Creek', 'Seagull Bay', 'The Big City Parade'],
};
for (const [id, names] of Object.entries(LEVEL_NAMES)) GAMES[id].levelNames = names;
// Dash: the quickest a level could possibly be run, at full dash speed with Vegemite the whole way.
const DASH_MIN_TIME = [5380, 6270, 6880, 7400, 7700, 8370].map((len) => Math.floor(len / 450));

export class GameError extends Error {}

// ---------- Codes ----------
// Crockford base32: no I, L, O or U, so it reads aloud and types without mix-ups. 16 characters
// is 80 bits, far too many to guess, even before the rate limits.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function newCode() {
  const bytes = crypto.randomBytes(16);
  const chars = [...bytes].map((b) => ALPHABET[b % 32]).join('');
  return chars.match(/.{4}/g).join('-');
}
/** Tidy what someone typed: any case, spaces or dashes, and the letters people mix up with digits. */
export function normaliseCode(input) {
  if (typeof input !== 'string') return '';
  const s = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{16}$/.test(s) ? s.match(/.{4}/g).join('-') : '';
}
const hashCode = (code) => crypto.createHmac('sha256', config.ipHashSalt).update(`game-player:${code}`).digest('hex');

// ---------- Names ----------
// Letters, numbers, spaces and a little punctuation; 3 to 20 characters. Kept clean with a short
// list of words that have no place on a family Christmas site. Moderators can hide anything else.
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]{1,18}[\p{L}\p{N}_.']$/u;
// Blocked anywhere in the name, even run together or spelt with numbers (f4ck)...
const BLOCKED_ANYWHERE = ['fuck', 'fuk', 'shit', 'cunt', 'bitch', 'pussy', 'whore', 'slut', 'nigg', 'faggot', 'nazi', 'hitler', 'penis', 'vagina', 'porn', 'wank', 'twat', 'dildo'];
// ...and these only as a whole word, so Dickson, Peacock and Grapefruit are fine.
const BLOCKED_WORDS = ['dick', 'cock', 'fag', 'rape', 'rapist', 'bastard', 'arse', 'ass', 'admin', 'moderator', 'santa'];
const unLeet = (s) => s.toLowerCase().replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/@/g, 'a');
export function cleanName(input) {
  const name = String(input ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (name.length < 3 || name.length > 20) throw new GameError('Pick a name between 3 and 20 characters.');
  if (!NAME_RE.test(name)) throw new GameError('Use letters, numbers and spaces in your name (it can’t start or end with a space).');
  const squashed = unLeet(name).replace(/[^a-z]/g, '');
  const words = unLeet(name).split(/[^a-z]+/);
  if (BLOCKED_ANYWHERE.some((w) => squashed.includes(w)) || words.some((w) => BLOCKED_WORDS.includes(w))) throw new GameError('Pick a different name: that one won’t fit on a family leaderboard.');
  return name;
}

// ---------- Scores ----------
/**
 * Checks the scores a browser sends, in the shape { street: { 0: { stars, score } }, dash: {...}, fire: {...} }.
 * Returns a clean list of rows. Anything impossible is refused outright rather than trimmed.
 */
export function cleanScores(input) {
  const rows = [];
  if (input == null) return rows;
  if (typeof input !== 'object' || Array.isArray(input)) throw new GameError('Those scores don’t look right.');
  for (const [game, levels] of Object.entries(input)) {
    const g = GAMES[game];
    if (!g) throw new GameError('Those scores don’t look right.');
    if (levels == null) continue;
    if (typeof levels !== 'object' || Array.isArray(levels)) throw new GameError('Those scores don’t look right.');
    for (const [key, v] of Object.entries(levels)) {
      const level = Number(key);
      if (!Number.isInteger(level) || level < 0 || level >= g.levels || !v || typeof v !== 'object') throw new GameError('Those scores don’t look right.');
      const stars = v.stars ?? 0;
      const score = Math.round(v.score ?? 0);
      if (!Number.isInteger(stars) || stars < 0 || stars > 3) throw new GameError('Those scores don’t look right.');
      if (!Number.isFinite(score) || score < 0 || score > g.maxScore) throw new GameError('Those scores don’t look right.');
      let time = null;
      if (game === 'dash' && v.time != null) {
        time = Number(v.time);
        if (!Number.isFinite(time) || time < DASH_MIN_TIME[level] || time > 24 * 3600) throw new GameError('Those scores don’t look right.');
      }
      rows.push({ game, level, stars, score, time });
    }
  }
  return rows;
}

/** Keeps the best of what's stored and what's sent: more stars, a higher score, a quicker time. */
function mergeScores(playerId, rows) {
  const now = Date.now();
  const upsert = db.prepare(`
    INSERT INTO game_scores (player_id, game, level, stars, score, time, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (player_id, game, level) DO UPDATE SET
      stars = MAX(stars, excluded.stars),
      score = MAX(score, excluded.score),
      time = CASE WHEN time IS NULL THEN excluded.time WHEN excluded.time IS NULL THEN time ELSE MIN(time, excluded.time) END,
      updated_at = CASE WHEN excluded.stars > stars OR excluded.score > score THEN excluded.updated_at ELSE updated_at END
  `);
  for (const r of rows) upsert.run(playerId, r.game, r.level, r.stars, r.score, r.time, now);
}

/** Everything stored for a player, in the same shape the browser sends. */
export function scoresFor(playerId) {
  const out = { street: {}, dash: {}, fire: {} };
  for (const r of db.prepare('SELECT game, level, stars, score, time FROM game_scores WHERE player_id = ?').all(playerId)) {
    out[r.game][r.level] = r.time == null ? { stars: r.stars, score: r.score } : { stars: r.stars, score: r.score, time: r.time };
  }
  return out;
}

// ---------- Players ----------
export function playerForCode(code) {
  const c = normaliseCode(code);
  if (!c) return null;
  return db.prepare('SELECT * FROM game_players WHERE code_hash = ?').get(hashCode(c)) || null;
}

export function createPlayer(rawName, scores, ipHash) {
  const name = cleanName(rawName);
  const rows = cleanScores(scores);
  if (db.prepare('SELECT 1 FROM game_players WHERE name = ?').get(name)) throw new GameError('Someone already has that name. Try another.');
  const code = newCode();
  const now = Date.now();
  const id = transaction(() => {
    const { lastInsertRowid } = db.prepare('INSERT INTO game_players (name, code_hash, created_at, seen_at, ip_hash) VALUES (?, ?, ?, ?, ?)')
      .run(name, hashCode(code), now, now, ipHash);
    mergeScores(Number(lastInsertRowid), rows);
    return Number(lastInsertRowid);
  });
  return { player: { id, name }, code, scores: scoresFor(id) };
}

/** Adds the browser's scores to the player's and returns the combined best, for the browser to keep. */
export function syncPlayer(player, scores) {
  const rows = cleanScores(scores);
  transaction(() => {
    mergeScores(player.id, rows);
    db.prepare('UPDATE game_players SET seen_at = ? WHERE id = ?').run(Date.now(), player.id);
  });
  return scoresFor(player.id);
}

export function renamePlayer(player, rawName) {
  const name = cleanName(rawName);
  if (db.prepare('SELECT 1 FROM game_players WHERE name = ? AND id != ?').get(name, player.id)) throw new GameError('Someone already has that name. Try another.');
  db.prepare('UPDATE game_players SET name = ? WHERE id = ?').run(name, player.id); // a hidden player stays hidden
  return name;
}

// ---------- The boards ----------
/** One game's board: most stars first, then the highest total score, then whoever got there first. */
/**
 * A game's board: everyone with a star or a point in it, ranked by stars and then score. Over the
 * whole game (stars and scores added up across its levels), or for one level, where a quicker
 * time settles a tie.
 */
export function leaderboard(game, { limit = 50, playerId = null, level = null } = {}) {
  const g = GAMES[game];
  const one = level != null;
  const ranked = one
    ? `SELECT p.id, p.name, s.stars, s.score, s.time, s.updated_at AS at,
              RANK() OVER (ORDER BY s.stars DESC, s.score DESC, COALESCE(s.time, 0) ASC) AS rank
       FROM game_players p JOIN game_scores s ON s.player_id = p.id
       WHERE s.game = ? AND s.level = ? AND p.hidden = 0 AND (s.stars > 0 OR s.score > 0)`
    : `SELECT p.id, p.name, SUM(s.stars) AS stars, SUM(s.score) AS score, NULL AS time, MAX(s.updated_at) AS at,
              RANK() OVER (ORDER BY SUM(s.stars) DESC, SUM(s.score) DESC) AS rank
       FROM game_players p JOIN game_scores s ON s.player_id = p.id
       WHERE s.game = ? AND p.hidden = 0
       GROUP BY p.id
       HAVING SUM(s.stars) > 0 OR SUM(s.score) > 0`;
  const args = one ? [game, level] : [game];
  const shape = (r) => ({ rank: r.rank, name: r.name, stars: r.stars, score: r.score, ...(r.time != null ? { time: r.time } : {}), me: r.id === playerId });
  const rows = db.prepare(`${ranked} ORDER BY rank, at LIMIT ?`).all(...args, limit).map(shape);
  let me = null;
  if (playerId != null) {
    const r = db.prepare(`SELECT * FROM (${ranked}) WHERE id = ?`).get(...args, playerId);
    if (r) me = shape(r);
  }
  const players = db.prepare(`SELECT COUNT(*) AS n FROM (${ranked})`).get(...args).n;
  return {
    game, name: g.name, level: one ? level : null, levelName: one ? g.levelNames[level] : null,
    levels: g.levelNames, maxStars: one ? 3 : g.levels * 3, players, rows, me,
  };
}
