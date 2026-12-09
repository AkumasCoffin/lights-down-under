import { db, transaction } from '../db.js';
import { currentSeason } from '../config.js';
import { requireUser, requireOwner, hashPassword, validatePassword } from '../auth.js';
import { deletePhoto, photoUrls } from '../images.js';
import { REPORT_REASONS } from './public.js';
import { detailsFromRow } from '../fields.js';
import { ratingSummary, visitCount } from './ratings.js';
import { sendEditLinkQuietly } from '../editlinks.js';
import { syncAutoStreets } from '../streets.js';

const STATUSES = ['pending', 'approved', 'rejected'];

function adminDisplay(row, reports) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    lat: row.lat,
    lng: row.lng,
    suburb: row.suburb,
    state: row.state,
    postcode: row.postcode,
    photo: photoUrls(row),
    status: row.status,
    season: row.season,
    reportCount: row.report_count,
    editedAt: row.edited_at,
    ownerCanEdit: Boolean(row.owner_email),
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
    reviewedBy: row.reviewer_email || null,
    ...detailsFromRow(row),
    rating: ratingSummary(row.id, row.season),
    visits: visitCount(row.id, row.season),
    reports: reports?.map((r) => ({ reason: REPORT_REASONS[r.reason] || r.reason, note: r.note, createdAt: r.created_at })),
  };
}

export default async function adminRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/api/admin/summary', async (request) => {
    const season = Number(request.query.season) || currentSeason();
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const row of db.prepare('SELECT status, COUNT(*) AS n FROM displays WHERE season = ? GROUP BY status').all(season)) {
      counts[row.status] = row.n;
    }
    counts.reported = db.prepare(`SELECT COUNT(*) AS n FROM displays WHERE season = ? AND status = 'approved' AND report_count > 0`).get(season).n;
    counts.streets = db.prepare('SELECT COUNT(*) AS n FROM streets WHERE season = ?').get(season).n;
    counts.edited = db.prepare(`SELECT COUNT(*) AS n FROM displays WHERE season = ? AND status = 'approved' AND edited_at IS NOT NULL`).get(season).n;
    const seasons = db.prepare('SELECT DISTINCT season FROM displays ORDER BY season DESC').all().map((r) => r.season);
    if (!seasons.includes(currentSeason())) seasons.unshift(currentSeason());
    return { season, currentSeason: currentSeason(), seasons, counts };
  });

  app.get('/api/admin/displays', async (request, reply) => {
    const view = String(request.query.view || 'pending');
    const season = Number(request.query.season) || currentSeason();
    let rows;
    const select = `SELECT d.*, u.email AS reviewer_email FROM displays d LEFT JOIN users u ON u.id = d.reviewed_by`;
    if (view === 'edited') {
      rows = db.prepare(`${select} WHERE d.season = ? AND d.status = 'approved' AND d.edited_at IS NOT NULL ORDER BY d.edited_at ASC`).all(season);
    } else if (view === 'reported') {
      rows = db.prepare(`${select} WHERE d.season = ? AND d.status = 'approved' AND d.report_count > 0 ORDER BY d.report_count DESC, d.created_at DESC`).all(season);
    } else if (STATUSES.includes(view)) {
      const order = view === 'pending' ? 'ASC' : 'DESC';
      rows = db.prepare(`${select} WHERE d.season = ? AND d.status = ? ORDER BY d.created_at ${order} LIMIT 500`).all(season, view);
    } else {
      return reply.code(400).send({ error: 'Unknown view.' });
    }

    const reportsFor = db.prepare('SELECT reason, note, created_at FROM reports WHERE display_id = ? ORDER BY created_at DESC');
    return {
      displays: rows.map((row) => adminDisplay(row, row.report_count > 0 ? reportsFor.all(row.id) : [])),
    };
  });

  app.patch('/api/admin/displays/:id', {
    schema: {
      body: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: STATUSES },
          title: { type: 'string', minLength: 3, maxLength: 80 },
          description: { type: 'string', maxLength: 600 },
          street: { type: 'string', minLength: 3, maxLength: 120 },
          clearReports: { type: 'boolean' },
          relist: { type: 'boolean' },
          clearEdited: { type: 'boolean' },
        },
        additionalProperties: false,
      },
    },
  }, async (request, reply) => {
    const id = Number(request.params.id);
    const existing = db.prepare('SELECT * FROM displays WHERE id = ?').get(id);
    if (!existing) return reply.code(404).send({ error: 'That display no longer exists.' });

    const { status, title, description, street, clearReports, relist, clearEdited } = request.body;
    transaction(() => {
      if (title !== undefined) db.prepare('UPDATE displays SET title = ? WHERE id = ?').run(title.trim(), id);
      if (description !== undefined) db.prepare('UPDATE displays SET description = ? WHERE id = ?').run(description.trim(), id);
      if (street !== undefined) db.prepare('UPDATE displays SET street = ? WHERE id = ?').run(street.trim(), id);
      if (status !== undefined) {
        db.prepare('UPDATE displays SET status = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?')
          .run(status, Date.now(), request.user.id, id);
      }
      if (relist) {
        // Bring a display from an earlier season onto this season's map.
        db.prepare(`UPDATE displays SET season = ?, status = 'approved', reviewed_at = ?, reviewed_by = ? WHERE id = ?`)
          .run(currentSeason(), Date.now(), request.user.id, id);
      }
      if (clearEdited || status === 'rejected') db.prepare('UPDATE displays SET edited_at = NULL WHERE id = ?').run(id);
      if (clearReports || relist) {
        db.prepare('DELETE FROM reports WHERE display_id = ?').run(id);
        db.prepare('UPDATE displays SET report_count = 0 WHERE id = ?').run(id);
      }
    });

    const row = db.prepare(`SELECT d.*, u.email AS reviewer_email FROM displays d LEFT JOIN users u ON u.id = d.reviewed_by WHERE d.id = ?`).get(id);
    // First approval: tell the owner it's live (their email also has the edit link).
    if (status === 'approved' && existing.status === 'pending') sendEditLinkQuietly(row, 'approved', request.log);
    if (status !== undefined || relist || street !== undefined) syncAutoStreets(request.log);
    return adminDisplay(row, []);
  });

  app.delete('/api/admin/displays/:id', async (request, reply) => {
    const id = Number(request.params.id);
    const row = db.prepare('SELECT photo FROM displays WHERE id = ?').get(id);
    if (!row) return reply.code(404).send({ error: 'That display no longer exists.' });
    db.prepare('DELETE FROM displays WHERE id = ?').run(id);
    await deletePhoto(row.photo);
    syncAutoStreets(request.log);
    return { ok: true };
  });

  // ---- Users (owners only) ----
  app.get('/api/admin/users', { preHandler: requireOwner }, async () => ({
    users: db.prepare('SELECT id, email, role, created_at, last_login_at FROM users ORDER BY created_at').all()
      .map((u) => ({ id: u.id, email: u.email, role: u.role, createdAt: u.created_at, lastLoginAt: u.last_login_at })),
  }));

  app.post('/api/admin/users', {
    preHandler: requireOwner,
    schema: {
      body: {
        type: 'object',
        required: ['email', 'password', 'role'],
        properties: {
          email: { type: 'string', maxLength: 254, pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$' },
          password: { type: 'string', maxLength: 200 },
          role: { type: 'string', enum: ['owner', 'moderator'] },
        },
      },
    },
  }, async (request, reply) => {
    const { email, password, role } = request.body;
    const problem = validatePassword(password);
    if (problem) return reply.code(400).send({ error: problem, field: 'password' });
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email.trim())) {
      return reply.code(409).send({ error: 'An account with that email already exists.', field: 'email' });
    }
    const { lastInsertRowid } = db.prepare('INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, ?, ?)')
      .run(email.trim(), await hashPassword(password), role, Date.now());
    return reply.code(201).send({ id: Number(lastInsertRowid), email: email.trim(), role });
  });

  app.delete('/api/admin/users/:id', { preHandler: requireOwner }, async (request, reply) => {
    const id = Number(request.params.id);
    if (id === request.user.id) return reply.code(400).send({ error: 'You can’t remove your own account.' });
    const { changes } = db.prepare('DELETE FROM users WHERE id = ?').run(id);
    if (!changes) return reply.code(404).send({ error: 'That account no longer exists.' });
    return { ok: true };
  });
}
