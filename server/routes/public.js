import { db } from '../db.js';
import { config, currentSeason, inAustralia } from '../config.js';
import { hashIp } from '../auth.js';
import { savePhoto, deletePhoto, photoUrls, PhotoError } from '../images.js';
import { searchPlaces, reverseGeocode, GeoBusyError } from '../geo.js';
import { verifyTurnstile } from '../turnstile.js';
import { clientIp } from '../util.js';

export const REPORT_REASONS = {
  gone: 'Not there or lights are off this year',
  location: 'Pin is in the wrong place',
  inappropriate: 'Inappropriate photo or text',
  private: 'Shows private information',
  other: 'Something else',
};

export function publicDisplay(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    lat: row.lat,
    lng: row.lng,
    suburb: row.suburb,
    state: row.state,
    photo: photoUrls(row),
    createdAt: row.created_at,
  };
}

const cleanText = (value, max) =>
  String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, max);

export default async function publicRoutes(app) {
  app.get('/api/config', async () => ({
    turnstileSiteKey: config.turnstileSecret ? config.turnstileSiteKey : '',
    season: currentSeason(),
    reportReasons: REPORT_REASONS,
    maxUploadMb: config.maxUploadMb,
    tiles: config.tiles,
  }));

  app.get('/api/displays', async (request, reply) => {
    const rows = db.prepare(`
      SELECT * FROM displays WHERE status = 'approved' AND season = ? ORDER BY created_at DESC
    `).all(currentSeason());
    reply.header('Cache-Control', 'public, max-age=30');
    return { season: currentSeason(), displays: rows.map(publicDisplay) };
  });

  app.get('/api/displays/:id', async (request, reply) => {
    const row = db.prepare(`SELECT * FROM displays WHERE id = ? AND status = 'approved' AND season = ?`)
      .get(Number(request.params.id), currentSeason());
    if (!row) return reply.code(404).send({ error: 'That display isn’t on the map.' });
    return publicDisplay(row);
  });

  app.get('/api/geocode', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const q = cleanText(request.query.q, 120);
    if (q.length < 3) return reply.code(400).send({ error: 'Type at least 3 characters.' });
    try {
      return { results: await searchPlaces(q) };
    } catch (err) {
      request.log.warn({ err }, 'geocode failed');
      const busy = err instanceof GeoBusyError;
      return reply.code(busy ? 503 : 502).send({ error: 'Address search isn’t responding. Try again in a moment.' });
    }
  });

  app.post('/api/displays', {
    config: { rateLimit: { max: 6, timeWindow: '1 hour' } },
  }, async (request, reply) => {
    const fields = {};
    let photoBuffer = null;

    try {
      for await (const part of request.parts()) {
        if (part.type === 'file') {
          if (part.fieldname === 'photo' && !photoBuffer) photoBuffer = await part.toBuffer();
          else part.file.resume();
        } else {
          fields[part.fieldname] = part.value;
        }
      }
    } catch (err) {
      if (err.code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.code(413).send({ error: `That photo is too large. Use one under ${config.maxUploadMb} MB.` });
      }
      if (err.code === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
        return reply.code(400).send({ error: 'Send the form as multipart/form-data.' });
      }
      throw err;
    }

    const ip = clientIp(request);
    if (!(await verifyTurnstile(fields['cf-turnstile-response'], ip))) {
      return reply.code(400).send({ error: 'The spam check didn’t pass. Complete it again, then resubmit.', field: 'turnstile' });
    }

    const title = cleanText(fields.title, 80);
    const description = cleanText(fields.description, 600);
    const lat = Number(fields.lat);
    const lng = Number(fields.lng);

    if (title.length < 3) return reply.code(400).send({ error: 'Give your display a name of at least 3 characters.', field: 'title' });
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inAustralia(lat, lng)) {
      return reply.code(400).send({ error: 'Set a location in Australia for your display.', field: 'location' });
    }
    if (!photoBuffer?.length) return reply.code(400).send({ error: 'Add a photo of your lights.', field: 'photo' });

    const place = await reverseGeocode(lat, lng);
    if (place.inAu === false) {
      return reply.code(400).send({ error: 'That location is outside Australia. Move the pin onto your house.', field: 'location' });
    }

    let photo;
    try {
      photo = await savePhoto(photoBuffer);
    } catch (err) {
      if (err instanceof PhotoError) return reply.code(400).send({ error: err.message, field: 'photo' });
      throw err;
    }

    try {
      const { lastInsertRowid } = db.prepare(`
        INSERT INTO displays (title, description, lat, lng, suburb, state, postcode,
          photo, photo_w, photo_h, photo_lqip, season, submitter_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(title, description, Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6,
        place.suburb, place.state, place.postcode, photo.id, photo.width, photo.height, photo.placeholder,
        currentSeason(), hashIp(ip), Date.now());
      return reply.code(201).send({ id: Number(lastInsertRowid), status: 'pending' });
    } catch (err) {
      await deletePhoto(photo.id);
      throw err;
    }
  });

  app.post('/api/displays/:id/report', {
    config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
  }, async (request, reply) => {
    const id = Number(request.params.id);
    const reason = String(request.body?.reason ?? '');
    const note = cleanText(request.body?.note, 300);
    if (!REPORT_REASONS[reason]) return reply.code(400).send({ error: 'Choose a reason for the report.' });

    const display = db.prepare(`SELECT id FROM displays WHERE id = ? AND status = 'approved'`).get(id);
    if (!display) return reply.code(404).send({ error: 'That display isn’t on the map.' });

    const { changes } = db.prepare(`
      INSERT OR IGNORE INTO reports (display_id, reason, note, reporter_hash, created_at) VALUES (?, ?, ?, ?, ?)
    `).run(id, reason, note, hashIp(clientIp(request)), Date.now());
    if (changes) db.prepare('UPDATE displays SET report_count = report_count + 1 WHERE id = ?').run(id);
    return { ok: true };
  });
}
