import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ldu-test-'));
process.env.DATA_DIR = tmp;
process.env.PUBLIC_URL = 'https://ldu.example';
process.env.NODE_ENV = 'test';
process.env.TURNSTILE_SECRET = '';

const { buildApp } = await import('../server/app.js');
const { db } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');
const sharp = (await import('sharp')).default;

const ORIGIN = 'https://ldu.example';
const DETAILS = {
  relationship: 'owner', street: '12 Peel Street', suburb: 'Tamworth', state: 'NSW', postcode: '2340',
  displayType: 'light_show', features: JSON.stringify(['music', 'inflatables', 'bogus']), radioFreq: '88.1 FM',
  startDate: '2026-12-01', endDate: '2026-12-31', lightsOn: '19:30', lightsOff: '23:00',
  theme: 'Classic', setupTime: '3 weekends', yearsRunning: '7', parking: 'Street parking', favouriteDetail: 'The singing reindeer',
};
let app;
let jpeg;

// Stub Nominatim so tests don't hit the network.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (String(url).includes('nominatim') && String(url).includes('polygon_geojson')) {
    // Street shape lookups: Peel Street, Tamworth exists; anything else doesn't.
    const found = decodeURIComponent(String(url)).toLowerCase().includes('peel street, tamworth');
    return new Response(JSON.stringify(found ? [{
      category: 'highway', name: 'Peel Street', lat: '-31.0905', lon: '150.9291',
      address: { road: 'Peel Street', suburb: 'Tamworth', state: 'New South Wales', 'ISO3166-2-lvl4': 'AU-NSW', country_code: 'au' },
      geojson: { type: 'LineString', coordinates: [[150.925, -31.09], [150.9291, -31.0905], [150.933, -31.091]] },
    }] : []), { status: 200 });
  }
  if (String(url).includes('nominatim')) {
    return new Response(JSON.stringify({
      address: { house_number: '345', road: 'Peel Street', suburb: 'Tamworth', state: 'New South Wales', 'ISO3166-2-lvl4': 'AU-NSW', postcode: '2340', country_code: 'au' },
    }), { status: 200 });
  }
  return realFetch(url, opts);
};

function multipart(fields, file) {
  const boundary = '----ldu' + Math.random().toString(16).slice(2);
  const parts = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (file) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`));
    parts.push(file.data, Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  // Each request gets its own visitor IP so the per-IP rate limit doesn't trip during tests.
  const ip = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
  return { payload: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, origin: ORIGIN, 'cf-connecting-ip': ip } };
}

async function login(email, password, ip) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN, ...(ip ? { 'cf-connecting-ip': ip } : {}) }, payload: { email, password } });
  return { res, cookie: res.cookies.find((c) => c.name === 'ldu_session') };
}

before(async () => {
  app = await buildApp({ logger: false });
  jpeg = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: '#ffb547' } })
    .jpeg()
    .withExif({ IFD0: { Make: 'TestCam' } })
    .toBuffer();
  db.prepare('INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, ?, ?)')
    .run('owner@example.com', await hashPassword('correct horse battery'), 'owner', Date.now());
});

after(async () => {
  await app.close();
  db.close();
  globalThis.fetch = realFetch;
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('public list starts empty', async () => {
  const res = await app.inject('/api/displays');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().displays, []);
});

test('security headers are set', async () => {
  const res = await app.inject('/');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-security-policy'], /default-src 'self'/);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
});

test('submission → pending → approve → public, with photo variants', async () => {
  const body = multipart({ ...DETAILS, title: '<img src=x onerror=alert(1)> Reindeer', description: 'Nightly 8–11pm', lat: '-31.0905', lng: '150.9291' },
    { name: 'lights.jpg', type: 'image/jpeg', data: jpeg });
  const res = await app.inject({ method: 'POST', url: '/api/displays', ...body });
  assert.equal(res.statusCode, 201, res.body);
  const { id } = res.json();

  // Not public until approved.
  assert.equal((await app.inject('/api/displays')).json().displays.length, 0);

  const row = db.prepare('SELECT * FROM displays WHERE id = ?').get(id);
  assert.equal(row.status, 'pending');
  assert.equal(row.suburb, 'Tamworth');
  assert.equal(row.street, '12 Peel Street');
  assert.equal(row.features, '["music","inflatables"]', 'unknown features dropped');
  assert.equal(row.radio_freq, '88.1');
  assert.equal(row.years_running, 7);
  assert.equal(row.state, 'NSW');
  assert.equal(row.photo_w, 720);
  assert.match(row.photo_lqip, /^data:image\/webp;base64,/);
  for (const f of ['sq.avif', 'sq.webp', 'preview.avif', 'preview.webp', 'full.avif', 'full.webp']) {
    assert.ok(fs.existsSync(path.join(tmp, 'uploads', `${row.photo}_${f}`)), f);
  }
  const fullMeta = await sharp(path.join(tmp, 'uploads', `${row.photo}_full.webp`)).metadata();
  assert.equal(fullMeta.width, 1600);
  assert.equal(fullMeta.exif, undefined, 'EXIF stripped');

  const { cookie } = await login('owner@example.com', 'correct horse battery');
  const approve = await app.inject({
    method: 'PATCH', url: `/api/admin/displays/${id}`,
    headers: { origin: ORIGIN }, cookies: { ldu_session: cookie.value }, payload: { status: 'approved' },
  });
  assert.equal(approve.statusCode, 200, approve.body);

  const list = (await app.inject('/api/displays')).json().displays;
  assert.equal(list.length, 1);
  assert.equal(list[0].title, '<img src=x onerror=alert(1)> Reindeer'); // stored as text; UI renders via textContent
  assert.equal(list[0].photo.preview.avif, `/uploads/${row.photo}_preview.avif`);
  assert.equal('submitter_hash' in list[0], false);
  assert.equal(list[0].displayType, 'light_show');
  assert.deepEqual(list[0].features, ['music', 'inflatables']);
  assert.equal(list[0].timezone, 'Australia/Sydney');
  assert.equal(list[0].lightsOn, '19:30');

  const img = await app.inject(list[0].photo.sq.avif);
  assert.equal(img.statusCode, 200);
  assert.equal(img.headers['content-type'], 'image/avif');
});

test('rejects non-images disguised as images', async () => {
  const body = multipart({ ...DETAILS, title: 'Sneaky', lat: '-31.09', lng: '150.93' },
    { name: 'shell.php.jpg', type: 'image/jpeg', data: Buffer.from('<?php system($_GET["c"]); ?>') });
  const res = await app.inject({ method: 'POST', url: '/api/displays', ...body });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().field, 'photo');
});

test('rejects locations outside Australia', async () => {
  const body = multipart({ ...DETAILS, title: 'London lights', lat: '51.5', lng: '-0.12' }, { name: 'a.jpg', type: 'image/jpeg', data: jpeg });
  const res = await app.inject({ method: 'POST', url: '/api/displays', ...body });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().field, 'location');
});

test('validates the new form fields', async () => {
  const cases = [
    [{ street: 'Peel Street' }, 'street'],
    [{ relationship: 'neighbour' }, 'relationship'],
    [{ displayType: 'drone_show' }, 'displayType'],
    [{ state: 'XX' }, 'state'],
    [{ postcode: '23' }, 'postcode'],
    [{ radioFreq: '200' }, 'radioFreq'],
    [{ startDate: '2026-12-20', endDate: '2026-12-01' }, 'endDate'],
    [{ lightsOn: '25:00' }, 'lightsOn'],
    [{ yearsRunning: 'lots' }, 'yearsRunning'],
  ];
  for (const [override, field] of cases) {
    const body = multipart({ ...DETAILS, ...override, title: 'Check', lat: '-31.09', lng: '150.93' }, { name: 'a.jpg', type: 'image/jpeg', data: jpeg });
    const res = await app.inject({ method: 'POST', url: '/api/displays', ...body });
    assert.equal(res.statusCode, 400, `${field}: ${res.body}`);
    assert.equal(res.json().field, field);
  }
  for (const street of ['3/45 Smith St', '12A Smith Street', 'Unit 3, 45 Smith St', 'Lot 7 Gum Rd', '12-14 Smith St']) {
    const body = multipart({ ...DETAILS, street, title: 'Okay', lat: '-31.09', lng: 'x' }, null);
    const res = await app.inject({ method: 'POST', url: '/api/displays', ...body });
    assert.equal(res.json().field, 'location', `${street} should pass the street check`); // fails later, on location
  }
});

test('visitors can’t set owner-only fields', async () => {
  const body = multipart({ ...DETAILS, relationship: 'visitor', title: 'Seen it', lat: '-31.0911', lng: '150.9301' },
    { name: 'a.jpg', type: 'image/jpeg', data: jpeg });
  const res = await app.inject({ method: 'POST', url: '/api/displays', ...body });
  assert.equal(res.statusCode, 201, res.body);
  const row = db.prepare('SELECT setup_time, years_running FROM displays WHERE id = ?').get(res.json().id);
  assert.equal(row.setup_time, null);
  assert.equal(row.years_running, null);
});

test('admin API requires a session', async () => {
  const res = await app.inject('/api/admin/displays?view=pending');
  assert.equal(res.statusCode, 401);
});

test('wrong password is refused', async () => {
  const { res } = await login('owner@example.com', 'nope nope nope');
  assert.equal(res.statusCode, 401);
});

test('cross-origin writes are blocked', async () => {
  const { cookie } = await login('owner@example.com', 'correct horse battery');
  const res = await app.inject({
    method: 'DELETE', url: '/api/admin/displays/1',
    headers: { origin: 'https://evil.example' }, cookies: { ldu_session: cookie.value },
  });
  assert.equal(res.statusCode, 403);
});

test('session cookie is httpOnly, secure and strict', async () => {
  const { cookie } = await login('owner@example.com', 'correct horse battery');
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.secure, true);
  assert.equal(cookie.sameSite, 'Strict');
});

test('reports are counted once per visitor', async () => {
  const id = db.prepare(`SELECT id FROM displays WHERE status = 'approved'`).get().id;
  const send = () => app.inject({
    method: 'POST', url: `/api/displays/${id}/report`,
    headers: { origin: ORIGIN, 'cf-connecting-ip': '203.0.113.9' }, payload: { reason: 'gone' },
  });
  assert.equal((await send()).statusCode, 200);
  assert.equal((await send()).statusCode, 200);
  assert.equal(db.prepare('SELECT report_count FROM displays WHERE id = ?').get(id).report_count, 1);
});

test('owners can add moderators; moderators cannot manage users', async () => {
  const { cookie } = await login('owner@example.com', 'correct horse battery');
  const add = await app.inject({
    method: 'POST', url: '/api/admin/users', headers: { origin: ORIGIN }, cookies: { ldu_session: cookie.value },
    payload: { email: 'mod@example.com', password: 'moderator pass 1', role: 'moderator' },
  });
  assert.equal(add.statusCode, 201, add.body);

  const mod = await login('mod@example.com', 'moderator pass 1');
  const list = await app.inject({ url: '/api/admin/users', cookies: { ldu_session: mod.cookie.value } });
  assert.equal(list.statusCode, 403);
});

test('delete removes the photo files', async () => {
  const row = db.prepare(`SELECT id, photo FROM displays LIMIT 1`).get();
  const { cookie } = await login('owner@example.com', 'correct horse battery');
  const res = await app.inject({ method: 'DELETE', url: `/api/admin/displays/${row.id}`, headers: { origin: ORIGIN }, cookies: { ldu_session: cookie.value } });
  assert.equal(res.statusCode, 200);
  assert.equal(fs.readdirSync(path.join(tmp, 'uploads')).filter((f) => f.startsWith(row.photo)).length, 0);
});

test('CF-Connecting-IP is only trusted from TRUSTED_PROXIES', async () => {
  const { clientIp } = await import('../server/util.js');
  const log = { warn() {} };
  const req = (remoteAddress) => ({ socket: { remoteAddress }, headers: { 'cf-connecting-ip': '203.0.113.9' }, log });
  assert.equal(clientIp(req('127.0.0.1')), '203.0.113.9');
  assert.equal(clientIp(req('::ffff:127.0.0.1')), '203.0.113.9');
  assert.equal(clientIp(req('192.168.1.50')), '192.168.1.50', 'spoofed header from an untrusted address is ignored');
});

async function approvedDisplay(title) {
  const body = multipart({ ...DETAILS, relationship: 'visitor', title, lat: '-31.0905', lng: '150.9291' },
    { name: 'a.jpg', type: 'image/jpeg', data: jpeg });
  const { id } = (await app.inject({ method: 'POST', url: '/api/displays', ...body })).json();
  db.prepare(`UPDATE displays SET status = 'approved' WHERE id = ?`).run(id);
  return id;
}
const rate = (id, stars, { ip = '203.0.113.50', cookie } = {}) => app.inject({
  method: 'POST', url: `/api/displays/${id}/rating`, payload: { stars },
  headers: { origin: ORIGIN, 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) },
});
const voterCookie = (res) => res.cookies.find((c) => c.name === 'ldu_voter');

test('ratings: one per visitor, can be changed, capped per connection', async () => {
  const id = await approvedDisplay('Rated house');
  const first = await rate(id, 4);
  assert.equal(first.statusCode, 200, first.body);
  const cookie = voterCookie(first);
  assert.ok(cookie?.httpOnly, 'anonymous voter cookie is httpOnly');
  assert.deepEqual(first.json().rating, { avg: 4, count: 1 });

  const changed = await rate(id, 2, { cookie: `ldu_voter=${cookie.value}` });
  assert.deepEqual(changed.json().rating, { avg: 2, count: 1 }, 'same visitor changes their rating, not adds one');

  const mine = await app.inject({ url: '/api/mine', headers: { cookie: `ldu_voter=${cookie.value}` } });
  assert.equal(mine.json().ratings[id], 2);

  // Two more visitors on the same connection are fine, a fourth isn't.
  assert.equal((await rate(id, 5)).statusCode, 200);
  assert.equal((await rate(id, 5)).statusCode, 200);
  assert.equal((await rate(id, 5)).statusCode, 429);
  assert.equal((await rate(id, 5, { ip: '203.0.113.51' })).statusCode, 200);

  assert.equal((await rate(id, 6)).statusCode, 400);
  assert.equal((await rate(id, 0, { ip: '203.0.113.52' })).statusCode, 400);
  const listed = (await app.inject({ url: '/api/displays' })).json().displays.find((d) => d.id === id);
  assert.deepEqual(listed.rating, { avg: 4.3, count: 4, score: 3.9286 }, 'score is the leaderboard’s weighted average: (3 × 3.5 + 17) / (3 + 4)');
});

test('ratings: pending displays and owners rating themselves are refused', async () => {
  const body = multipart({ ...DETAILS, title: 'Mine', lat: '-31.0905', lng: '150.9291' }, { name: 'a.jpg', type: 'image/jpeg', data: jpeg });
  body.headers['cf-connecting-ip'] = '203.0.113.77';
  const { id } = (await app.inject({ method: 'POST', url: '/api/displays', ...body })).json();
  assert.equal((await rate(id, 5, { ip: '203.0.113.77' })).statusCode, 404, 'pending');
  db.prepare(`UPDATE displays SET status = 'approved' WHERE id = ?`).run(id);
  assert.equal((await rate(id, 5, { ip: '203.0.113.77' })).statusCode, 403, 'owner rating own display');
  assert.equal((await rate(id, 5, { ip: '203.0.113.78' })).statusCode, 200);
});

test('leaderboard weights by number of ratings and filters by state', async () => {
  const lucky = await approvedDisplay('One lucky vote');
  const solid = await approvedDisplay('Crowd favourite');
  await rate(lucky, 5, { ip: '198.18.0.1' });
  for (let i = 0; i < 12; i++) await rate(solid, i % 4 ? 5 : 4, { ip: `198.18.1.${i}` });
  const board = (await app.inject({ url: '/api/leaderboard' })).json();
  const order = board.entries.map((e) => e.id);
  assert.ok(order.indexOf(solid) < order.indexOf(lucky), `many good ratings beat one perfect one: ${JSON.stringify(board.entries.map((e) => [e.id, e.title, e.rating]))} solid=${solid} lucky=${lucky}`);
  assert.equal(board.entries[0].rank, 1);
  assert.equal((await app.inject({ url: '/api/leaderboard?state=WA' })).json().entries.length, 0);
  assert.ok(board.sections.length >= 1, 'grouped by state');
  assert.ok(board.sections.every((s) => s.entries.every((e) => e.state === s.name)));
  const nsw = (await app.inject({ url: '/api/leaderboard?state=NSW' })).json();
  assert.ok(nsw.sections.every((s) => s.state === 'NSW' && s.entries.every((e) => e.suburb === s.name)), 'grouped by suburb');
  assert.equal((await app.inject({ url: '/api/leaderboard?state=XX' })).statusCode, 400);
});

test('reverse lookup fills in the address for a pin', async () => {
  const res = await app.inject({ url: '/api/reverse?lat=-31.0905&lng=150.9291' });
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json(), { street: '345 Peel Street', exact: true, suburb: 'Tamworth', state: 'NSW', postcode: '2340', inAu: true });
  assert.equal((await app.inject({ url: '/api/reverse?lat=51.5&lng=-0.12' })).statusCode, 400);
  assert.equal((await app.inject({ url: '/api/reverse?lat=abc&lng=1' })).statusCode, 400);
});

test('visits: one per visitor, undoable, counted on the display', async () => {
  const id = await approvedDisplay('Visited house');
  const first = await app.inject({ method: 'POST', url: `/api/displays/${id}/visit`, headers: { origin: ORIGIN, 'cf-connecting-ip': '203.0.113.90' } });
  assert.equal(first.statusCode, 200, first.body);
  const cookie = `ldu_voter=${voterCookie(first).value}`;
  const again = await app.inject({ method: 'POST', url: `/api/displays/${id}/visit`, headers: { origin: ORIGIN, cookie, 'cf-connecting-ip': '203.0.113.90' } });
  assert.deepEqual(again.json(), { visited: true, count: 1 }, 'same visitor counted once');
  const mine = (await app.inject({ url: '/api/mine', headers: { cookie } })).json();
  assert.deepEqual(mine.visits, [id]);
  assert.equal((await app.inject({ url: `/api/displays/${id}` })).json().visits, 1);
  const undo = await app.inject({ method: 'DELETE', url: `/api/displays/${id}/visit`, headers: { origin: ORIGIN, cookie } });
  assert.deepEqual(undo.json(), { visited: false, count: 0 });
});

test('display links carry share tags and a share image', async () => {
  const id = await approvedDisplay('Share & <Tell>');
  const page = await app.inject({ url: `/?d=${id}` });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /<meta property="og:title" content="Share &amp; &lt;Tell&gt; · Christmas lights in Tamworth">/);
  assert.ok(page.body.includes(`<meta property="og:image" content="https://ldu.example/og/${id}.jpg?v=`), 'share image tag');
  assert.match(page.body, /og:description" content="Computerised light show in Tamworth, NSW\. 7:30pm to 11pm nightly/);
  const plain = await app.inject({ url: '/' });
  assert.match(plain.body, /og:image" content="https:\/\/ldu.example\/assets\/og.png"/);
  const img = await app.inject({ url: `/og/${id}.jpg` });
  assert.equal(img.statusCode, 200);
  assert.equal(img.headers['content-type'], 'image/jpeg');
  const meta = await sharp(img.rawPayload).metadata();
  assert.deepEqual([meta.width, meta.height, meta.format], [1200, 630, 'jpeg']);
  assert.equal((await app.inject({ url: '/og/999999.jpg' })).statusCode, 404);
});

test('state and suburb pages list displays, ranked', async () => {
  const page = await app.inject({ url: '/nsw/tamworth' });
  assert.equal(page.statusCode, 200, page.body.slice(0, 200));
  assert.match(page.body, /<h1>Christmas lights in Tamworth<\/h1>/);
  assert.match(page.body, /Top rated in Tamworth/);
  assert.match(page.body, /Crowd favourite/);
  assert.doesNotMatch(page.body, /<script>|onerror=/, 'titles are escaped');
  assert.equal((await app.inject({ url: '/NSW/Tamworth' })).statusCode, 404, 'state must be lower case');
  assert.equal((await app.inject({ url: '/nsw/Tamworth' })).statusCode, 301);
  assert.equal((await app.inject({ url: '/nsw/nowhere-ville' })).statusCode, 404);
  const state = await app.inject({ url: '/nsw' });
  assert.match(state.body, /href="\/nsw\/tamworth"/);
  assert.equal((await app.inject({ url: '/admin/' })).statusCode, 200, 'other paths still served');
  const sitemap = await app.inject({ url: '/sitemap.xml' });
  assert.match(sitemap.body, /<loc>https:\/\/ldu.example\/nsw\/tamworth<\/loc>/);
});

test('owners see their edit link after submitting and can have it emailed', async () => {
  const { setTransport } = await import('../server/mailer.js');
  const sent = [];
  setTransport({ sendMail: async (msg) => { sent.push(msg); } });
  try {
    const body = multipart({ ...DETAILS, title: 'Link on screen', lat: '-31.0911', lng: '150.9301' },
      { name: 'a.jpg', type: 'image/jpeg', data: jpeg });
    const res = await app.inject({ method: 'POST', url: '/api/displays', ...body });
    assert.equal(res.statusCode, 201, res.body);
    const { id, editUrl, emailed, canEmail } = res.json();
    assert.equal(emailed, false);
    assert.equal(canEmail, true);
    const token = /\/edit\/#d=(\d+)&t=([\w-]{32})$/.exec(editUrl)?.[2];
    assert.ok(token, 'edit link returned');
    const view = await app.inject({ url: `/api/edit/${id}`, headers: { 'x-edit-token': token } });
    assert.equal(view.json().hasEmail, false);

    const email = (to, t = token) => app.inject({ method: 'POST', url: `/api/edit/${id}/email`, payload: { email: to }, headers: { origin: ORIGIN, 'x-edit-token': t } });
    assert.equal((await email('owner2@example.com', 'x'.repeat(32))).statusCode, 403, 'needs the token');
    assert.equal((await email('not an email')).statusCode, 400);
    const ok = await email('Owner2@Example.com');
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'owner2@example.com');
    assert.ok(sent[0].text.includes(editUrl), 'emails the same link');
    assert.equal(db.prepare('SELECT owner_email FROM displays WHERE id = ?').get(id).owner_email, 'owner2@example.com');

    const visitor = multipart({ ...DETAILS, relationship: 'visitor', title: 'Spotted house', lat: '-31.0921', lng: '150.9311' },
      { name: 'a.jpg', type: 'image/jpeg', data: jpeg });
    const v = await app.inject({ method: 'POST', url: '/api/displays', ...visitor });
    assert.equal(v.json().editUrl, null, 'visitors get no edit link');
  } finally {
    setTransport(null);
  }
});

test('owners get an edit link by email and can edit with it', async () => {
  const { setTransport } = await import('../server/mailer.js');
  const sent = [];
  setTransport({ sendMail: async (msg) => { sent.push(msg); } });
  try {
    const body = multipart({ ...DETAILS, ownerEmail: 'Owner@Example.com', title: 'Editable house', lat: '-31.0905', lng: '150.9291' },
      { name: 'a.jpg', type: 'image/jpeg', data: jpeg });
    const res = await app.inject({ method: 'POST', url: '/api/displays', ...body });
    assert.equal(res.statusCode, 201, res.body);
    const { id, emailed } = res.json();
    assert.equal(emailed, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'owner@example.com');
    const link = /\/edit\/#d=(\d+)&t=([\w-]{32})/.exec(sent[0].text);
    assert.ok(link, 'email contains the edit link');
    assert.equal(Number(link[1]), id);
    const token = link[2];
    const row = db.prepare('SELECT owner_email, edit_nonce FROM displays WHERE id = ?').get(id);
    assert.ok(!JSON.stringify(row).includes(token), 'token itself is not stored');

    const auth = { origin: ORIGIN, 'x-edit-token': token };
    assert.equal((await app.inject({ url: `/api/edit/${id}`, headers: { 'x-edit-token': 'x'.repeat(32) } })).statusCode, 403);
    const view = await app.inject({ url: `/api/edit/${id}`, headers: auth });
    assert.equal(view.json().title, 'Editable house');
    assert.equal('owner_email' in view.json(), false);

    // Approving sends the "you're live" email; editing a live display queues it for a look.
    const { cookie: sessionCookie } = await login('owner@example.com', 'correct horse battery');
    const cookie = `ldu_session=${sessionCookie.value}`;
    await app.inject({ method: 'PATCH', url: `/api/admin/displays/${id}`, payload: { status: 'approved' }, headers: { origin: ORIGIN, cookie } });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 2);
    assert.match(sent[1].subject, /is on the map/);

    const edit = multipart({ lightsOn: '20:15', lightsOff: '23:30', title: 'Edited house' }, null);
    const saved = await app.inject({ method: 'POST', url: `/api/edit/${id}`, ...edit, headers: { ...edit.headers, 'x-edit-token': token } });
    assert.equal(saved.statusCode, 200, saved.body);
    assert.equal(saved.json().lightsOn, '20:15');
    assert.equal(saved.json().title, 'Edited house');
    assert.equal(saved.json().street, DETAILS.street, 'untouched fields kept');
    const queue = await app.inject({ url: '/api/admin/displays?view=edited', headers: { cookie } });
    assert.ok(queue.json().displays.some((d) => d.id === id), 'shows in the Edited queue');

    const bad = multipart({ street: 'No number street' }, null);
    const rejected = await app.inject({ method: 'POST', url: `/api/edit/${id}`, ...bad, headers: { ...bad.headers, 'x-edit-token': token } });
    assert.equal(rejected.json().field, 'street');

    const resend = await app.inject({ method: 'POST', url: '/api/edit/resend', payload: { email: 'owner@example.com' }, headers: { origin: ORIGIN } });
    assert.equal(resend.statusCode, 200);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 3);
    const newToken = /\/edit\/#d=\d+&t=([\w-]{32})/.exec(sent[2].text)[1];
    assert.notEqual(newToken, token, 'resending makes a new link');
    assert.equal((await app.inject({ url: `/api/edit/${id}`, headers: auth })).statusCode, 403, 'old link stops working');
    auth['x-edit-token'] = newToken;
    const unknown = await app.inject({ method: 'POST', url: '/api/edit/resend', payload: { email: 'nobody@example.com' }, headers: { origin: ORIGIN } });
    assert.deepEqual(unknown.json(), { ok: true }, 'same answer for unknown addresses');
    assert.equal(sent.length, 3);

    const del = await app.inject({ method: 'DELETE', url: `/api/edit/${id}`, headers: auth });
    assert.equal(del.statusCode, 200);
    assert.equal(db.prepare('SELECT 1 FROM displays WHERE id = ?').get(id), undefined);
  } finally {
    setTransport(null);
  }
});

test('site files are revalidated so updates show up straight away', async () => {
  const res = await app.inject({ url: '/js/app.js' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'public, max-age=0');
  assert.ok(res.headers.etag, 'has an ETag');
  const again = await app.inject({ url: '/js/app.js', headers: { 'if-none-match': res.headers.etag } });
  assert.equal(again.statusCode, 304);
});

test('pages are fetched fresh each visit', async () => {
  for (const url of ['/', '/nsw']) {
    const res = await app.inject({ url });
    assert.equal(res.headers['cache-control'], 'no-cache', url);
  }
});

test('street names are tidied so houses on the same street match', async () => {
  const { streetName } = await import('../server/streets.js');
  assert.equal(streetName('12 Peel St'), 'Peel Street');
  assert.equal(streetName('Unit 2/14 peel street'), 'Peel Street');
  assert.equal(streetName('3-5 Old Prospect Rd.'), 'Old Prospect Road');
  assert.equal(streetName('Lot 7 Acacia Pl'), 'Acacia Place');
  assert.equal(streetName('42'), null);
});

test('light streets: found automatically, marked by moderators, shown on suburb pages', async () => {
  const { syncAutoStreetsNow, AUTO_MIN } = await import('../server/streets.js');
  for (let i = 0; i < AUTO_MIN; i++) await approvedDisplay(`Peel house ${i}`);
  await syncAutoStreetsNow();
  let streets = (await app.inject({ url: '/api/streets' })).json().streets;
  const peel = streets.find((s) => s.name === 'Peel Street');
  assert.ok(peel, 'Peel Street became a light street');
  assert.equal(peel.kind, 'auto');
  assert.ok(peel.displayIds.length >= AUTO_MIN);
  assert.equal(peel.lines[0].length, 3, 'has the street shape');
  assert.deepEqual(peel.lines[0][0], [-31.09, 150.925], 'stored as [lat, lng]');

  // Moderators: login required; OSM lookup must find the street in that suburb.
  assert.equal((await app.inject({ method: 'POST', url: '/api/admin/streets', headers: { origin: ORIGIN }, payload: { name: 'Maple St', suburb: 'Greystanes', state: 'NSW' } })).statusCode, 401);
  const { cookie } = await login('owner@example.com', 'correct horse battery', '198.51.100.7');
  const headers = { origin: ORIGIN, cookie: `ldu_session=${cookie.value}` };
  const missing = await app.inject({ method: 'POST', url: '/api/admin/streets', headers, payload: { name: 'Maple St', suburb: 'Greystanes', state: 'NSW' } });
  assert.equal(missing.statusCode, 422);
  assert.match(missing.json().error, /Couldn’t find Maple Street in Greystanes/);
  // ...or be placed by hand.
  const placed = await app.inject({ method: 'POST', url: '/api/admin/streets', headers, payload: { name: 'Maple St', suburb: 'Greystanes', state: 'NSW', note: 'Both sides', lat: -33.82, lng: 150.94 } });
  assert.equal(placed.statusCode, 200, placed.body);
  assert.equal(placed.json().name, 'Maple Street');
  assert.equal((await app.inject({ method: 'POST', url: '/api/admin/streets', headers, payload: { name: 'Maple Street', suburb: 'greystanes', state: 'NSW', lat: -33.82, lng: 150.94 } })).statusCode, 422, 'no duplicates');
  // Marking an automatic street takes it over.
  const marked = await app.inject({ method: 'POST', url: '/api/admin/streets', headers, payload: { name: 'Peel Street', suburb: 'Tamworth', state: 'NSW', note: 'Best after 9pm' } });
  assert.equal(marked.json().kind, 'manual');
  assert.equal(marked.json().id, peel.id);

  streets = (await app.inject({ url: '/api/streets' })).json().streets;
  assert.equal(streets.filter((s) => s.name === 'Peel Street').length, 1);

  // A suburb with only a marked street gets a page; the street is on it.
  const page = await app.inject({ url: '/nsw/greystanes' });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /Light streets/);
  assert.match(page.body, /Maple Street/);
  assert.match(page.body, /Both sides/);
  assert.match((await app.inject({ url: '/nsw' })).body, /Greystanes<\/a> <span>1 light street/);
  assert.match((await app.inject({ url: '/sitemap.xml' })).body, /\/nsw\/greystanes</);

  const del = await app.inject({ method: 'DELETE', url: `/api/admin/streets/${placed.json().id}`, headers });
  assert.equal(del.statusCode, 200);
  assert.equal((await app.inject({ url: '/nsw/greystanes' })).statusCode, 404);
});

test('owner stats count views and yard-sign scans, once per connection a day', async () => {
  const id = await approvedDisplay('Stats house');
  const { editToken, newNonce } = await import('../server/editlinks.js');
  db.prepare('UPDATE displays SET edit_nonce = ? WHERE id = ?').run(newNonce(), id);
  const token = editToken(db.prepare('SELECT * FROM displays WHERE id = ?').get(id));
  const open = (ip, src = '') => app.inject({ url: `/api/displays/${id}?count=1${src}`, headers: { 'cf-connecting-ip': ip } });

  await open('203.0.113.1');
  await open('203.0.113.1'); // same connection, same day: once
  await open('203.0.113.2', '&src=sign');
  await open('203.0.113.1', '&src=sign'); // already viewed today, but this is their first scan
  await app.inject({ url: `/api/displays/${id}` }); // the map refreshing data doesn't count
  await app.inject({ method: 'POST', url: `/api/displays/${id}/visit`, headers: { origin: ORIGIN, 'cf-connecting-ip': '203.0.113.9' } });

  assert.equal((await app.inject({ url: `/api/edit/${id}/stats`, headers: { 'x-edit-token': 'x'.repeat(32) } })).statusCode, 403);
  const stats = (await app.inject({ url: `/api/edit/${id}/stats`, headers: { 'x-edit-token': token } })).json();
  assert.deepEqual(stats.week, { views: 2, scans: 2, visits: 1, ratings: 0 });
  assert.equal(stats.season.views, 2);
  assert.equal(stats.rating, null);
});

test('yard sign QR code points at the display', async () => {
  const id = await approvedDisplay('Sign house');
  const res = await app.inject({ url: `/qr/${id}.svg` });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /image\/svg\+xml/);
  assert.match(res.body, /^<svg/);
  assert.equal((await app.inject({ url: '/qr/999999.svg' })).statusCode, 404);
});

test('privacy policy and terms pages render and are linked', async () => {
  for (const [url, heading] of [['/privacy', 'Privacy policy'], ['/terms', 'Terms of use']]) {
    const res = await app.inject({ url });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.body, new RegExp(`<h1>${heading}</h1>`));
    assert.match(res.body, /href="\/terms"/);
    assert.match(res.body, /href="\/privacy"/);
  }
  assert.match((await app.inject({ url: '/sitemap.xml' })).body, /\/privacy<\/loc>/);
});

test('a "$" in a display title cannot break the share tags', async () => {
  const id = await approvedDisplay("Best $' lights $& $1 $`");
  const html = (await app.inject({ url: `/?d=${id}` })).body;
  assert.match(html, /<meta property="og:title" content="Best \$&#39; lights \$&amp; \$1 \$` · Christmas lights in [^"<>]*">/);
  assert.equal((html.match(/<meta property="og:title"/g) || []).length, 1);
});

test('IPv6 visitors are counted by their /64, IPv4 by address', async () => {
  const { ipKey } = await import('../server/util.js');
  assert.equal(ipKey('2001:db8:1:2:3:4:5:6'), ipKey('2001:db8:1:2:ffff::9'));
  assert.notEqual(ipKey('2001:db8:1:2::1'), ipKey('2001:db8:1:3::1'));
  assert.equal(ipKey('203.0.113.7'), '203.0.113.7');
});

test('rate-limited requests explain themselves', async () => {
  const send = () => app.inject({ method: 'POST', url: '/api/edit/resend', payload: { email: 'nobody@example.com' }, headers: { origin: ORIGIN, 'cf-connecting-ip': '192.0.2.77' } });
  for (let i = 0; i < 4; i++) await send();
  const res = await send();
  assert.equal(res.statusCode, 429);
  assert.match(res.json().error, /Too many attempts/);
});

test('the Santa Tracker is served at /santa, and /santa/ redirects there', async () => {
  const page = await app.inject({ url: '/santa' });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /Santa Tracker/);
  const slash = await app.inject({ url: '/santa/?demo' });
  assert.equal(slash.statusCode, 301);
  assert.equal(slash.headers.location, '/santa?demo');
});

test('the games are served under /games, and the old /game address sends visitors there', async () => {
  for (const [url, title] of [['/games', /Christmas games/], ['/games/street', /Light Up the Street/], ['/games/dash', /Summer Christmas Dash/], ['/games/firetruck', /Fire Truck Run/]]) {
    const page = await app.inject({ url });
    assert.equal(page.statusCode, 200, url);
    assert.match(page.body, title);
    const slash = await app.inject({ url: `${url}/` });
    assert.equal(slash.statusCode, 301);
    assert.equal(slash.headers.location, url);
  }
  for (const url of ['/game', '/game/']) {
    const res = await app.inject({ url });
    assert.equal(res.statusCode, 301);
    assert.equal(res.headers.location, '/games');
  }
});
