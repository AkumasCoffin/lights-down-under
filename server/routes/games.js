// The games leaderboard: joining, linking another device with a code, keeping scores in step, the
// boards themselves, and moderators taking names down. See server/games.js.
import { db } from '../db.js';
import { config } from '../config.js';
import { hashIp, requireUser } from '../auth.js';
import { clientKey, clientIp } from '../util.js';
import { verifyTurnstile } from '../turnstile.js';
import { canEmail, sendMail, simpleEmail } from '../mailer.js';
import { EMAIL_RE } from '../editlinks.js';
import { GAMES, GameError, createPlayer, playerForCode, syncPlayer, renamePlayer, scoresFor, leaderboard, normaliseCode } from '../games.js';

/** The player whose code came in the X-Player-Code header, or a 401. */
function needPlayer(request, reply) {
  const player = playerForCode(request.headers['x-player-code']);
  if (!player) {
    reply.code(401).send({ error: 'That leaderboard code isn’t recognised. It may have been removed.', field: 'code' });
    return null;
  }
  return player;
}

function guard(fn) {
  return async (request, reply) => {
    try {
      return await fn(request, reply);
    } catch (err) {
      if (err instanceof GameError) return reply.code(422).send({ error: err.message });
      throw err;
    }
  };
}

const SCORES = { type: 'object' }; // checked properly by cleanScores

export async function publicGameRoutes(app) {
  // Join: a username and this browser's scores. Answers with the player's code, shown only now.
  app.post('/api/games/players', {
    schema: {
      body: {
        type: 'object', required: ['name'], additionalProperties: false,
        properties: { name: { type: 'string', maxLength: 60 }, scores: SCORES, turnstile: { type: 'string', maxLength: 2048 } },
      },
    },
    config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
  }, guard(async (request, reply) => {
    if (!(await verifyTurnstile(request.body.turnstile, clientIp(request), request.log))) {
      return reply.code(400).send({ error: 'The spam check didn’t pass. Complete it again, then try once more.', field: 'turnstile' });
    }
    const { player, code, scores } = createPlayer(request.body.name, request.body.scores, hashIp(clientKey(request)));
    return { name: player.name, code, scores };
  }));

  // Link this browser to a player with their code. This browser's scores are added to theirs.
  app.post('/api/games/link', {
    schema: {
      body: {
        type: 'object', required: ['code'], additionalProperties: false,
        properties: { code: { type: 'string', maxLength: 40 }, scores: SCORES, turnstile: { type: 'string', maxLength: 2048 } },
      },
    },
    config: { rateLimit: { max: 20, timeWindow: '1 hour' } },
  }, guard(async (request, reply) => {
    if (!(await verifyTurnstile(request.body.turnstile, clientIp(request), request.log))) {
      return reply.code(400).send({ error: 'The spam check didn’t pass. Complete it again, then try once more.', field: 'turnstile' });
    }
    const code = normaliseCode(request.body.code);
    const player = code && playerForCode(code);
    if (!player) return reply.code(404).send({ error: 'That code doesn’t match anyone. Check it and try again.', field: 'code' });
    return { name: player.name, code, scores: syncPlayer(player, request.body.scores) };
  }));

  // After each level: send this browser's best, get back the best across all the player's devices.
  app.post('/api/games/sync', {
    schema: { body: { type: 'object', additionalProperties: false, properties: { scores: SCORES } } },
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, guard(async (request, reply) => {
    const player = needPlayer(request, reply);
    if (!player) return reply;
    return { name: player.name, scores: syncPlayer(player, request.body.scores) };
  }));

  app.patch('/api/games/me', {
    schema: { body: { type: 'object', required: ['name'], additionalProperties: false, properties: { name: { type: 'string', maxLength: 60 } } } },
    config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
  }, guard(async (request, reply) => {
    const player = needPlayer(request, reply);
    if (!player) return reply;
    return { name: renamePlayer(player, request.body.name) };
  }));

  // Leave the leaderboard: the name and the scores stored here go. The browser keeps its own.
  app.delete('/api/games/me', {
    config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
  }, async (request, reply) => {
    const player = needPlayer(request, reply);
    if (!player) return reply;
    db.prepare('DELETE FROM game_players WHERE id = ?').run(player.id);
    return { ok: true };
  });

  // Email the player their code. The address is used to send this one email and isn't stored.
  app.post('/api/games/email-code', {
    schema: { body: { type: 'object', required: ['email'], additionalProperties: false, properties: { email: { type: 'string', maxLength: 200 } } } },
    config: { rateLimit: { max: 5, timeWindow: '1 hour' } },
  }, async (request, reply) => {
    const code = normaliseCode(request.headers['x-player-code']);
    const player = code && playerForCode(code);
    if (!player) return reply.code(401).send({ error: 'That leaderboard code isn’t recognised. It may have been removed.', field: 'code' });
    const email = request.body.email.trim();
    if (!EMAIL_RE.test(email)) return reply.code(400).send({ error: 'That email address doesn’t look right.', field: 'email' });
    if (!canEmail()) return reply.code(503).send({ error: 'Email isn’t working right now. Copy the code instead.' });
    const { text, html } = simpleEmail({
      heading: `Your leaderboard code, ${player.name}`,
      paragraphs: [
        `Your code is ${code}`,
        'Use it to put your game scores on another phone or computer, or to get them back if your browser is cleared. Open the leaderboard, choose “I have a code”, and type it in. Or just press the button below on the device you want to link.',
      ],
      button: { label: 'Link this device', url: `${config.publicUrl}/games/leaderboard#code=${code}` },
      footer: 'Anyone with this code can play as you, so don’t share it. You got this email because someone asked for the code on Lights Down Under’s games; if that wasn’t you, you can ignore it.',
    });
    try {
      await sendMail({ to: email, subject: 'Your Lights Down Under leaderboard code', text, html });
    } catch (err) {
      request.log.warn({ err }, 'couldn’t send leaderboard code');
      return reply.code(502).send({ error: 'The email didn’t send. Copy the code instead, or try again later.' });
    }
    return { ok: true };
  });

  app.get('/api/games/leaderboard', async (request, reply) => {
    const game = String(request.query.game || '');
    if (!GAMES[game]) return reply.code(404).send({ error: 'There’s no game by that name.' });
    let level = null;
    if (request.query.level != null && request.query.level !== '') {
      level = Number(request.query.level);
      if (!Number.isInteger(level) || level < 0 || level >= GAMES[game].levels) return reply.code(404).send({ error: 'That game doesn’t have a level like that.' });
    }
    const player = request.headers['x-player-code'] ? playerForCode(request.headers['x-player-code']) : null;
    reply.header('Cache-Control', request.headers['x-player-code'] ? 'private, no-store' : 'public, max-age=30');
    reply.header('Vary', 'X-Player-Code');
    return leaderboard(game, { playerId: player?.id ?? null, level });
  });
}

export async function adminGameRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/api/admin/game-players', async (request) => {
    const q = String(request.query.q || '').trim().slice(0, 40);
    const rows = db.prepare(`
      SELECT p.id, p.name, p.hidden, p.created_at, p.seen_at,
        COALESCE(SUM(CASE WHEN s.game = 'street' THEN s.stars END), 0) AS street,
        COALESCE(SUM(CASE WHEN s.game = 'dash' THEN s.stars END), 0) AS dash,
        COALESCE(SUM(CASE WHEN s.game = 'fire' THEN s.stars END), 0) AS fire
      FROM game_players p LEFT JOIN game_scores s ON s.player_id = p.id
      WHERE (? = '' OR p.name LIKE '%' || ? || '%')
      GROUP BY p.id ORDER BY p.seen_at DESC LIMIT 200
    `).all(q, q);
    const total = db.prepare('SELECT COUNT(*) AS n FROM game_players').get().n;
    return {
      total,
      players: rows.map((r) => ({ id: r.id, name: r.name, hidden: Boolean(r.hidden), createdAt: r.created_at, seenAt: r.seen_at, stars: { street: r.street, dash: r.dash, fire: r.fire } })),
    };
  });

  // Take a name off the boards (or put it back), reset a player's scores, or remove them.
  app.patch('/api/admin/game-players/:id', {
    schema: { body: { type: 'object', additionalProperties: false, properties: { hidden: { type: 'boolean' }, resetScores: { type: 'boolean' } } } },
  }, async (request, reply) => {
    const id = Number(request.params.id);
    if (!db.prepare('SELECT 1 FROM game_players WHERE id = ?').get(id)) return reply.code(404).send({ error: 'That player is gone.' });
    if (request.body.hidden !== undefined) db.prepare('UPDATE game_players SET hidden = ? WHERE id = ?').run(request.body.hidden ? 1 : 0, id);
    if (request.body.resetScores) db.prepare('DELETE FROM game_scores WHERE player_id = ?').run(id);
    return { ok: true, scores: scoresFor(id) };
  });

  app.delete('/api/admin/game-players/:id', async (request) => {
    db.prepare('DELETE FROM game_players WHERE id = ?').run(Number(request.params.id));
    return { ok: true };
  });
}
