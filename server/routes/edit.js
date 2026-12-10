// Owners editing their own display through the private link from their email.
// The token arrives in the X-Edit-Token header (never in the URL).
import { db, transaction } from '../db.js';
import { currentSeason } from '../config.js';
import { savePhoto, deletePhoto, photoUrls, PhotoError } from '../images.js';
import { cleanText, parseDetails, detailsFromRow, FieldError } from '../fields.js';
import { readForm } from '../multipart.js';
import { canEmail } from '../mailer.js';
import { EMAIL_RE, rowForToken, sendEditLink, sendEditLinkQuietly, newNonce } from '../editlinks.js';
import { ownerStats } from '../stats.js';
import { syncAutoStreets } from '../streets.js';

function ownerView(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    season: row.season,
    lat: row.lat,
    lng: row.lng,
    photo: photoUrls(row),
    suburb: row.suburb,
    state: row.state,
    hasEmail: Boolean(row.owner_email),
    ...detailsFromRow(row),
  };
}

function authorised(request, reply) {
  const row = rowForToken(Number(request.params.id), request.headers['x-edit-token']);
  if (!row) {
    reply.code(403).send({ error: 'That edit link isn’t valid any more. Ask for a new one below.' });
    return null;
  }
  if (row.status === 'rejected') {
    reply.code(403).send({ error: 'A moderator has taken this display down, so it can’t be edited.' });
    return null;
  }
  return row;
}

const limit = { config: { rateLimit: { max: 60, timeWindow: '1 hour' } } };

export default async function editRoutes(app) {
  app.get('/api/edit/:id/stats', limit, async (request, reply) => {
    const row = authorised(request, reply);
    return row ? ownerStats(row) : reply;
  });

  app.get('/api/edit/:id', limit, async (request, reply) => {
    const row = authorised(request, reply);
    return row ? ownerView(row) : reply;
  });

  app.post('/api/edit/:id', limit, async (request, reply) => {
    const row = authorised(request, reply);
    if (!row) return reply;
    const form = await readForm(request, reply);
    if (!form) return reply;
    const { fields, photoBuffer } = form;

    // Start from what's stored, so the form can send only what changed.
    const input = { ...detailsFromRow(row), suburb: row.suburb, state: row.state, title: row.title, description: row.description, ...fields, relationship: row.relationship };
    const title = cleanText(input.title, 80);
    if (title.length < 3) return reply.code(400).send({ error: 'Give the display a name of at least 3 characters.', field: 'title' });
    const description = cleanText(input.description, 600);
    let details;
    try {
      details = parseDetails(input);
    } catch (err) {
      if (err instanceof FieldError) return reply.code(400).send({ error: err.message, field: err.field });
      throw err;
    }

    let photo = null;
    if (photoBuffer) {
      try {
        photo = await savePhoto(photoBuffer);
      } catch (err) {
        if (err instanceof PhotoError) return reply.code(400).send({ error: err.message, field: 'photo' });
        throw err;
      }
    }

    const changes = {
      title,
      description,
      ...details,
      ...(photo ? { photo: photo.id, photo_w: photo.width, photo_h: photo.height, photo_lqip: photo.placeholder } : {}),
    };
    try {
      transaction(() => {
        const cols = Object.keys(changes);
        db.prepare(`UPDATE displays SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(changes), row.id);
        // Live displays go into the moderators' "Edited" queue so a changed photo or text gets a look.
        if (row.status === 'approved') db.prepare('UPDATE displays SET edited_at = COALESCE(edited_at, ?) WHERE id = ?').run(Date.now(), row.id);
      });
    } catch (err) {
      if (photo) await deletePhoto(photo.id);
      throw err;
    }
    if (photo && row.photo) await deletePhoto(row.photo).catch((err) => request.log.warn({ err }, 'old photo not deleted'));
    syncAutoStreets(request.log);
    return ownerView(db.prepare('SELECT * FROM displays WHERE id = ?').get(row.id));
  });

  app.delete('/api/edit/:id', limit, async (request, reply) => {
    const row = authorised(request, reply);
    if (!row) return reply;
    db.prepare('DELETE FROM displays WHERE id = ?').run(row.id);
    await deletePhoto(row.photo).catch((err) => request.log.warn({ err }, 'photo not deleted'));
    syncAutoStreets(request.log);
    return { ok: true };
  });

  // "Email me the link", from the thank-you screen or the edit page. The token proves it's the owner;
  // the address is kept so the "you're live" email and lost-link resends can reach them.
  app.post('/api/edit/:id/email', {
    config: { rateLimit: { max: 5, timeWindow: '1 hour' } },
    schema: {
      body: {
        type: 'object',
        required: ['email'],
        additionalProperties: false,
        properties: { email: { type: 'string', maxLength: 200 } },
      },
    },
  }, async (request, reply) => {
    const row = authorised(request, reply);
    if (!row) return reply;
    const email = request.body.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return reply.code(400).send({ error: 'That email address doesn’t look right.' });
    if (!canEmail()) return reply.code(503).send({ error: 'Email isn’t available on this site right now. Copy the link instead.' });
    db.prepare('UPDATE displays SET owner_email = ? WHERE id = ?').run(email, row.id);
    try {
      await sendEditLink({ ...row, owner_email: email }, 'requested');
    } catch (err) {
      request.log.warn({ err, displayId: row.id }, 'couldn’t send edit link');
      return reply.code(502).send({ error: 'The email didn’t send. Copy the link instead, or try again in a minute.' });
    }
    return { ok: true };
  });

  // Lost the email? Send the links again to the address on file. Always answers the same way,
  // so it can't be used to find out which addresses have displays.
  app.post('/api/edit/resend', {
    config: { rateLimit: { max: 4, timeWindow: '1 hour' } },
    schema: {
      body: {
        type: 'object',
        required: ['email'],
        additionalProperties: false,
        properties: { email: { type: 'string', maxLength: 200 } },
      },
    },
  }, async (request, reply) => {
    const email = request.body.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return reply.code(400).send({ error: 'That email address doesn’t look right.' });
    if (!canEmail()) return reply.code(503).send({ error: 'Email isn’t available on this site right now.' });
    const rows = db.prepare(`
      SELECT * FROM displays WHERE owner_email = ? AND status != 'rejected' AND season >= ? AND edit_nonce IS NOT NULL ORDER BY created_at DESC LIMIT 5
    `).all(email, currentSeason() - 1);
    // Each resend makes a fresh link and retires the old one, so a forwarded or leaked email stops
    // working. Sent in the background: waiting for SMTP would make known addresses answer slower.
    const rotate = db.prepare('UPDATE displays SET edit_nonce = ? WHERE id = ?');
    for (const row of rows) {
      const fresh = { ...row, edit_nonce: newNonce() };
      rotate.run(fresh.edit_nonce, row.id);
      sendEditLinkQuietly(fresh, 'resend', request.log);
    }
    return { ok: true };
  });
}
