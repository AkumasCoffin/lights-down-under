// Light streets: public list for the map, and moderators marking streets.
import QRCode from 'qrcode';
import { db } from '../db.js';
import { config, currentSeason, inAustralia } from '../config.js';
import { requireUser } from '../auth.js';
import { STATES } from '../fields.js';
import { listStreets, getStreet, addStreet, addStreetAt, StreetError, displayStreets, AUTO_MIN, syncAutoStreets } from '../streets.js';

export async function publicStreetRoutes(app) {
  app.get('/api/streets', async (request, reply) => {
    reply.header('Cache-Control', 'public, max-age=60');
    return { streets: listStreets() };
  });

  app.get('/api/streets/:id', async (request, reply) => {
    const street = getStreet(Number(request.params.id));
    if (!street || street.season !== currentSeason()) return reply.code(404).send({ error: 'That light street isn’t on this season’s map.' });
    return street;
  });

  // QR code for an owner's yard sign. Points at the public display link, so there's nothing secret in it.
  app.get('/qr/:file', async (request, reply) => {
    const id = Number(/^(\d+)\.svg$/.exec(request.params.file)?.[1]);
    const row = id && db.prepare(`SELECT id FROM displays WHERE id = ? AND status != 'rejected'`).get(id);
    if (!row) return reply.callNotFound();
    const svg = await QRCode.toString(`${config.publicUrl}/?d=${row.id}&src=sign`, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0f2230', light: '#ffffff' } });
    return reply.type('image/svg+xml').header('Cache-Control', 'public, max-age=86400').send(svg);
  });
}

const STREET_BODY = {
  type: 'object',
  required: ['name', 'suburb', 'state'],
  properties: {
    name: { type: 'string', minLength: 3, maxLength: 80 },
    suburb: { type: 'string', minLength: 2, maxLength: 60 },
    state: { type: 'string', enum: STATES },
    note: { type: 'string', maxLength: 200 },
    lat: { type: 'number' },
    lng: { type: 'number' },
  },
  additionalProperties: false,
};

export async function adminStreetRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/api/admin/streets', async (request) => {
    const season = Number(request.query.season) || currentSeason();
    // Streets with houses on the map but not enough for a light street yet, as suggestions.
    const marked = new Set(db.prepare('SELECT key FROM streets WHERE season = ?').all(season).map((r) => r.key));
    const nearly = [...displayStreets(season).values()]
      .filter((g) => g.ids.length >= 2 && !marked.has(g.key))
      .map((g) => ({ name: g.name, suburb: g.suburb, state: g.state, count: g.ids.length }));
    return { season, currentSeason: currentSeason(), autoMin: AUTO_MIN, streets: listStreets(season), nearly };
  });

  app.post('/api/admin/streets', {
    schema: { body: STREET_BODY },
    config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
  }, async (request, reply) => {
    const { lat, lng, ...fields } = request.body;
    try {
      if (lat !== undefined || lng !== undefined) {
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inAustralia(lat, lng)) {
          return reply.code(400).send({ error: 'That spot isn’t in Australia.' });
        }
        return addStreetAt({ ...fields, lat, lng }, request.user.id);
      }
      return await addStreet(fields, request.user.id);
    } catch (err) {
      if (err instanceof StreetError) return reply.code(422).send({ error: err.message });
      throw err;
    }
  });

  app.patch('/api/admin/streets/:id', {
    schema: {
      body: {
        type: 'object',
        properties: { note: { type: 'string', maxLength: 200 }, relist: { type: 'boolean' } },
        additionalProperties: false,
      },
    },
  }, async (request, reply) => {
    const id = Number(request.params.id);
    const row = db.prepare('SELECT * FROM streets WHERE id = ?').get(id);
    if (!row) return reply.code(404).send({ error: 'That street is no longer marked.' });
    if (request.body.note !== undefined) db.prepare('UPDATE streets SET note = ? WHERE id = ?').run(request.body.note.trim(), id);
    if (request.body.relist) {
      const season = currentSeason();
      if (db.prepare('SELECT 1 FROM streets WHERE season = ? AND key = ?').get(season, row.key)) {
        return reply.code(409).send({ error: `${row.name} is already on this season’s map.` });
      }
      db.prepare(`INSERT INTO streets (kind, key, name, suburb, state, note, lat, lng, lines, season, created_at, created_by)
        VALUES ('manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(row.key, row.name, row.suburb, row.state, row.note, row.lat, row.lng, row.lines, season, Date.now(), request.user.id);
      return getStreet(db.prepare('SELECT id FROM streets WHERE season = ? AND key = ?').get(season, row.key).id);
    }
    return getStreet(id);
  });

  app.delete('/api/admin/streets/:id', async (request, reply) => {
    const id = Number(request.params.id);
    const row = db.prepare('SELECT kind FROM streets WHERE id = ?').get(id);
    if (!row) return reply.code(404).send({ error: 'That street is no longer marked.' });
    db.prepare('DELETE FROM streets WHERE id = ?').run(id);
    // An automatic one comes straight back while enough houses are listed on it, which is right.
    syncAutoStreets(request.log);
    return { ok: true };
  });
}
