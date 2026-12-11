// The games leaderboard API: joining, codes, syncing, the boards and moderation.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ldu-games-test-'));
process.env.DATA_DIR = tmp;
process.env.PUBLIC_URL = 'https://ldu.example';
process.env.NODE_ENV = 'test';
process.env.TURNSTILE_SECRET = '';

const { buildApp } = await import('../server/app.js');
const { db } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');
const { setTransport } = await import('../server/mailer.js');
const { normaliseCode, cleanName } = await import('../server/games.js');
const { config } = await import('../server/config.js');

const ORIGIN = 'https://ldu.example';
let app;
const sent = [];
let ipN = 1;
const ip = () => `203.0.113.${(ipN++ % 250) + 1}`;

const post = (url, payload, headers = {}) => app.inject({ method: 'POST', url, payload, headers: { origin: ORIGIN, 'cf-connecting-ip': ip(), ...headers } });
const join = (name, scores) => post('/api/games/players', { name, scores });

before(async () => {
  app = await buildApp({ logger: false });
  setTransport({ sendMail: async (m) => { sent.push(m); } });
  db.prepare('INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, ?, ?)')
    .run('owner@example.com', await hashPassword('correct horse battery'), 'owner', Date.now());
});

after(async () => {
  await app.close();
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('codes are tidied: case, spaces and look-alike letters', () => {
  assert.equal(normaliseCode('7kq2 m9xd 4rtw hb3p'), '7KQ2-M9XD-4RTW-HB3P');
  assert.equal(normaliseCode('OOOO-IIII-LLLL-1111'), '0000-1111-1111-1111');
  assert.equal(normaliseCode('too short'), '');
});

test('names: length, characters and rude words', () => {
  assert.equal(cleanName('  Rooftop   Rhys '), 'Rooftop Rhys');
  assert.throws(() => cleanName('ab'));
  assert.throws(() => cleanName('<script>'));
  assert.throws(() => cleanName('Sh1t Head'));
  assert.throws(() => cleanName('big dick'));
  assert.equal(cleanName('Dickson'), 'Dickson'); // only whole words for the ambiguous ones
  assert.equal(cleanName('Grapefruit'), 'Grapefruit');
});

test('joining gives a code, and the scores go up with it', async () => {
  const res = await join('Shazza', { dash: { 0: { stars: 3, score: 2400, time: 41.5 } }, street: { 0: { stars: 2, score: 80 } } });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.name, 'Shazza');
  assert.match(body.code, /^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
  assert.deepEqual(body.scores.dash[0], { stars: 3, score: 2400, time: 41.5 });
  // Only a hash of the code is stored
  const row = db.prepare('SELECT * FROM game_players WHERE name = ?').get('Shazza');
  assert.ok(!JSON.stringify(row).includes(body.code));
});

test('names are unique, ignoring case', async () => {
  const res = await join('shazza', {});
  assert.equal(res.statusCode, 422);
});

test('impossible scores are refused', async () => {
  for (const scores of [
    { dash: { 0: { stars: 4, score: 10 } } },
    { dash: { 9: { stars: 1, score: 10 } } },
    { street: { 0: { stars: 1, score: 101 } } },
    { dash: { 0: { stars: 3, score: 100, time: 2 } } }, // quicker than possible
    { chess: { 0: { stars: 1, score: 1 } } },
  ]) {
    const res = await join(`Cheater ${Math.random().toString(36).slice(2, 6)}`, scores);
    assert.equal(res.statusCode, 422, JSON.stringify(scores));
  }
});

test('linking another device merges the best of both, and sync keeps it going', async () => {
  const { code } = (await join('Davo', { fire: { 0: { stars: 1, score: 500 } } })).json();
  // A second device with a better run on another town, and a worse one on the first
  const linked = await post('/api/games/link', { code: code.toLowerCase().replace(/-/g, ' '), scores: { fire: { 0: { stars: 0, score: 100 }, 1: { stars: 2, score: 900 } } } });
  assert.equal(linked.statusCode, 200);
  assert.equal(linked.json().name, 'Davo');
  assert.deepEqual(linked.json().scores.fire, { 0: { stars: 1, score: 500 }, 1: { stars: 2, score: 900 } });

  const synced = await post('/api/games/sync', { scores: { fire: { 0: { stars: 3, score: 1200 } } } }, { 'x-player-code': code });
  assert.equal(synced.statusCode, 200);
  assert.deepEqual(synced.json().scores.fire[0], { stars: 3, score: 1200 });

  assert.equal((await post('/api/games/link', { code: 'AAAA-BBBB-CCCC-DDDD' })).statusCode, 404);
  assert.equal((await post('/api/games/sync', { scores: {} }, { 'x-player-code': 'AAAA-BBBB-CCCC-DDDD' })).statusCode, 401);
});

test('the board ranks by stars, then score, and shows where you are', async () => {
  const a = (await join('Alpha', { dash: { 0: { stars: 3, score: 1000 }, 1: { stars: 3, score: 1000 } } })).json();
  await join('Bravo', { dash: { 0: { stars: 3, score: 5000 } } });
  await join('Charlie', { dash: { 0: { stars: 3, score: 3000 }, 1: { stars: 3, score: 100 } } });
  const res = await app.inject({ url: '/api/games/leaderboard?game=dash', headers: { 'x-player-code': a.code } });
  assert.equal(res.statusCode, 200);
  const board = res.json();
  assert.deepEqual(board.rows.slice(0, 3).map((r) => r.name), ['Charlie', 'Alpha', 'Bravo']);
  assert.equal(board.me.name, 'Alpha');
  assert.equal(board.me.rank, 2);
  assert.equal(board.maxStars, 18);
  assert.equal((await app.inject('/api/games/leaderboard?game=nope')).statusCode, 404);
});

test('each level has its own board, where a quicker time settles a tie', async () => {
  const d = (await join('Delta', { dash: { 2: { stars: 3, score: 4000, time: 90 } } })).json();
  await join('Echo', { dash: { 2: { stars: 3, score: 4000, time: 80 } } });
  await join('Foxtrot', { dash: { 2: { stars: 2, score: 9000, time: 70 }, 3: { stars: 1, score: 10 } } });
  const res = await app.inject({ url: '/api/games/leaderboard?game=dash&level=2', headers: { 'x-player-code': d.code } });
  assert.equal(res.statusCode, 200);
  const board = res.json();
  assert.deepEqual(board.rows.map((r) => r.name), ['Echo', 'Delta', 'Foxtrot']);
  assert.equal(board.rows[0].time, 80);
  assert.equal(board.levelName, 'Main Street at Sunset');
  assert.equal(board.levels.length, 6);
  assert.equal(board.maxStars, 3);
  assert.equal(board.players, 3);
  assert.equal(board.me.rank, 2);
  assert.equal((await app.inject('/api/games/leaderboard?game=dash&level=6')).statusCode, 404);
  assert.equal((await app.inject('/api/games/leaderboard?game=fire&level=x')).statusCode, 404);
});

test('joining and linking both need the spam check when it’s set up', async () => {
  const code = (await join('Golf Course', {})).json().code;
  const saved = [config.turnstileSecret, config.turnstileSiteKey];
  config.turnstileSecret = 'secret';
  config.turnstileSiteKey = 'site';
  try {
    const j = await post('/api/games/players', { name: 'Hotel Room', scores: {} });
    assert.equal(j.statusCode, 400);
    assert.equal(j.json().field, 'turnstile');
    const l = await post('/api/games/link', { code, scores: {} });
    assert.equal(l.statusCode, 400);
    assert.equal(l.json().field, 'turnstile');
  } finally {
    [config.turnstileSecret, config.turnstileSiteKey] = saved;
  }
  assert.equal((await post('/api/games/link', { code, scores: {} })).statusCode, 200);
});

test('the code can be emailed, and the address isn’t kept', async () => {
  const { code } = (await join('Mailbox', {})).json();
  const res = await post('/api/games/email-code', { email: 'player@example.com' }, { 'x-player-code': code });
  assert.equal(res.statusCode, 200);
  const mail = sent.at(-1);
  assert.equal(mail.to, 'player@example.com');
  assert.ok(mail.text.includes(code));
  assert.ok(mail.html.includes(`/games/leaderboard#code=${code}`));
  const everything = JSON.stringify(db.prepare('SELECT * FROM game_players').all());
  assert.ok(!everything.includes('player@example.com'));
  assert.equal((await post('/api/games/email-code', { email: 'not an email' }, { 'x-player-code': code })).statusCode, 400);
});

test('players can rename and leave', async () => {
  const { code } = (await join('Leaver', { street: { 1: { stars: 1, score: 50 } } })).json();
  const renamed = await app.inject({ method: 'PATCH', url: '/api/games/me', payload: { name: 'Leaver Two' }, headers: { origin: ORIGIN, 'x-player-code': code } });
  assert.equal(renamed.json().name, 'Leaver Two');
  const gone = await app.inject({ method: 'DELETE', url: '/api/games/me', headers: { origin: ORIGIN, 'x-player-code': code } });
  assert.equal(gone.statusCode, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM game_scores s JOIN game_players p ON p.id = s.player_id WHERE p.name = ?').get('Leaver Two').n, 0);
});

test('moderators can hide a player from the boards', async () => {
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: 'owner@example.com', password: 'correct horse battery' } });
  const cookie = login.cookies.find((c) => c.name === 'ldu_session').value;
  assert.equal((await app.inject('/api/admin/game-players')).statusCode, 401);
  const list = (await app.inject({ url: '/api/admin/game-players?q=Bravo', cookies: { ldu_session: cookie } })).json();
  const bravo = list.players.find((p) => p.name === 'Bravo');
  await app.inject({ method: 'PATCH', url: `/api/admin/game-players/${bravo.id}`, payload: { hidden: true }, headers: { origin: ORIGIN }, cookies: { ldu_session: cookie } });
  const board = (await app.inject('/api/games/leaderboard?game=dash')).json();
  assert.ok(!board.rows.some((r) => r.name === 'Bravo'));
});

test('the leaderboard page is served', async () => {
  const res = await app.inject('/games/leaderboard');
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /Leaderboard/);
});
