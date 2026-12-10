import { db } from '../db.js';
import { config, currentSeason, inAustralia } from '../config.js';
import { hashIp } from '../auth.js';
import { savePhoto, deletePhoto, photoUrls, PhotoError } from '../images.js';
import { searchPlaces, reverseGeocode, reverseAddress, GeoBusyError } from '../geo.js';
import { verifyTurnstile } from '../turnstile.js';
import { clientIp, clientKey } from '../util.js';
import { readForm } from '../multipart.js';
import { countView } from '../stats.js';
import { canEmail } from '../mailer.js';
import { EMAIL_RE, newNonce, sendEditLinkQuietly, editUrl } from '../editlinks.js';
import { ratingSummaries, ratingSummary, NO_RATING, visitCounts, visitCount } from './ratings.js';
import {
  RELATIONSHIPS, DISPLAY_TYPES, FEATURES, STATES, cleanText, parseDetails, detailsFromRow, FieldError,
} from '../fields.js';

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
    ...detailsFromRow(row),
  };
}

export default async function publicRoutes(app) {
  app.get('/api/config', async () => ({
    turnstileSiteKey: config.turnstileSecret ? config.turnstileSiteKey : '',
    season: currentSeason(),
    reportReasons: REPORT_REASONS,
    maxUploadMb: config.maxUploadMb,
    tiles: config.tiles,
    form: { relationships: RELATIONSHIPS, displayTypes: DISPLAY_TYPES, features: FEATURES, states: STATES },
    emailEnabled: canEmail(),
  }));

  app.get('/api/displays', async (request, reply) => {
    const rows = db.prepare(`
      SELECT * FROM displays WHERE status = 'approved' AND season = ? ORDER BY created_at DESC
    `).all(currentSeason());
    reply.header('Cache-Control', 'public, max-age=30');
    const ratings = ratingSummaries();
    const visits = visitCounts();
    return {
      season: currentSeason(),
      displays: rows.map((r) => ({ ...publicDisplay(r), rating: ratings.get(r.id) || NO_RATING, visits: visits.get(r.id) || 0 })),
    };
  });

  app.get('/api/displays/:id', async (request, reply) => {
    const row = db.prepare(`SELECT * FROM displays WHERE id = ? AND status = 'approved' AND season = ?`)
      .get(Number(request.params.id), currentSeason());
    if (!row) return reply.code(404).send({ error: 'That display isn’t on the map.' });
    if (request.query.count !== undefined) countView(row.id, hashIp(clientKey(request)), request.query.src === 'sign');
    return { ...publicDisplay(row), rating: ratingSummary(row.id), visits: visitCount(row.id) };
  });

  app.get('/api/geocode', {
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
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

  // Address at a map point, so dropping the pin can fill in the form.
  app.get('/api/reverse', {
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const lat = Number(request.query.lat);
    const lng = Number(request.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inAustralia(lat, lng)) {
      return reply.code(400).send({ error: 'That spot isn’t in Australia.' });
    }
    try {
      return await reverseAddress(lat, lng);
    } catch (err) {
      request.log.warn({ err }, 'reverse geocode failed');
      const busy = err instanceof GeoBusyError;
      return reply.code(busy ? 503 : 502).send({ error: 'Address lookup isn’t responding. Type the address in instead.' });
    }
  });

  app.post('/api/displays', {
    config: { rateLimit: { max: 6, timeWindow: '1 hour' } },
  }, async (request, reply) => {
    const form = await readForm(request, reply);
    if (!form) return reply;
    const { fields, photoBuffer } = form;

    const ip = clientIp(request);
    if (!(await verifyTurnstile(fields['cf-turnstile-response'], ip, request.log))) {
      return reply.code(400).send({ error: 'The spam check didn’t pass. Complete it again, then resubmit.', field: 'turnstile' });
    }

    const title = cleanText(fields.title, 80);
    const description = cleanText(fields.description, 600);
    const lat = Number(fields.lat);
    const lng = Number(fields.lng);

    if (title.length < 3) return reply.code(400).send({ error: 'Give the display a name of at least 3 characters.', field: 'title' });
    let details;
    try {
      details = parseDetails(fields);
    } catch (err) {
      if (err instanceof FieldError) return reply.code(400).send({ error: err.message, field: err.field });
      throw err;
    }
    const ownerEmail = cleanText(fields.ownerEmail, 200).toLowerCase();
    if (ownerEmail && !EMAIL_RE.test(ownerEmail)) {
      return reply.code(400).send({ error: 'That email address doesn’t look right.', field: 'ownerEmail' });
    }
    const isOwner = details.relationship === 'owner';
    const withEmail = Boolean(ownerEmail && isOwner && canEmail());
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inAustralia(lat, lng)) {
      return reply.code(400).send({ error: 'Put the pin on the display’s location in Australia.', field: 'location' });
    }
    if (!photoBuffer?.length) return reply.code(400).send({ error: 'Add a photo of the lights.', field: 'photo' });

    const place = await reverseGeocode(lat, lng);
    if (place.inAu === false) {
      return reply.code(400).send({ error: 'That pin is outside Australia. Move it onto the house.', field: 'location' });
    }

    let photo;
    try {
      photo = await savePhoto(photoBuffer);
    } catch (err) {
      if (err instanceof PhotoError) return reply.code(400).send({ error: err.message, field: 'photo' });
      throw err;
    }

    const row = {
      title,
      description,
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
      ...details,
      // The address the person typed wins; fall back to the map's postcode if they left it out.
      postcode: details.postcode || place.postcode,
      photo: photo.id,
      photo_w: photo.width,
      photo_h: photo.height,
      photo_lqip: photo.placeholder,
      season: currentSeason(),
      submitter_hash: hashIp(clientKey(request)),
      owner_email: withEmail ? ownerEmail : null,
      // Owners get a private edit link, shown once on the thank-you screen (and emailed if they ask).
      edit_nonce: isOwner ? newNonce() : null,
      created_at: Date.now(),
    };
    try {
      const cols = Object.keys(row);
      const { lastInsertRowid } = db.prepare(
        `INSERT INTO displays (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      ).run(...Object.values(row));
      const saved = { ...row, id: Number(lastInsertRowid) };
      if (withEmail) sendEditLinkQuietly(saved, 'submitted', request.log);
      return reply.code(201).send({
        id: saved.id,
        status: 'pending',
        emailed: withEmail,
        editUrl: isOwner ? editUrl(saved) : null,
        canEmail: isOwner && canEmail(),
      });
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
    `).run(id, reason, note, hashIp(clientKey(request)), Date.now());
    if (changes) db.prepare('UPDATE displays SET report_count = report_count + 1 WHERE id = ?').run(id);
    return { ok: true };
  });
}
