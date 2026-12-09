// Light streets: streets where lots of houses are lit up.
//
// Moderators can mark one by name ('manual'), without listing every house. Streets with
// AUTO_MIN or more listed displays become light streets on their own ('auto'), and are
// added and removed as displays come and go.
import { db } from './db.js';
import { currentSeason } from './config.js';
import { streetGeometry } from './geo.js';

export const AUTO_MIN = 3;

// Common Australian street-type abbreviations, so "Peel St" and "Peel Street" match.
const SUFFIXES = {
  st: 'street', rd: 'road', ave: 'avenue', av: 'avenue', dr: 'drive', ct: 'court', cres: 'crescent', cr: 'crescent',
  pl: 'place', pde: 'parade', tce: 'terrace', cl: 'close', hwy: 'highway', ln: 'lane', bvd: 'boulevard', blvd: 'boulevard',
  cct: 'circuit', gr: 'grove', gv: 'grove', wy: 'way', sq: 'square', esp: 'esplanade', cir: 'circle', pkwy: 'parkway',
};
const titleCase = (s) => s.replace(/\b([a-z])/g, (c) => c.toUpperCase());

/** "Unit 2/14 Peel St" -> "Peel Street". null if there's no street name left. */
export function streetName(street) {
  if (!street) return null;
  let s = String(street).trim().toLowerCase().replace(/\s+/g, ' ');
  s = s.replace(/^(?:(?:unit|apt|flat|shop|lot)\s*\d+[a-z]?\s*[,/]?\s*)/, '');
  s = s.replace(/^\d+[a-z]?(?:\s*[/-]\s*\d+[a-z]?)?\s*,?\s+/, '');
  s = s.replace(/[.,]+$/, '').trim();
  if (!/[a-z]{2}/.test(s)) return null;
  const words = s.split(' ');
  const last = words.length - 1;
  if (last > 0 && SUFFIXES[words[last].replace(/\.$/, '')]) words[last] = SUFFIXES[words[last].replace(/\.$/, '')];
  return titleCase(words.join(' '));
}

export const streetKey = (name, suburb, state) => `${state}|${String(suburb).trim().toLowerCase()}|${String(name).trim().toLowerCase()}`;

/** This season's approved displays grouped by street: Map key -> { name, suburb, state, ids, lat, lng }. */
export function displayStreets(season = currentSeason()) {
  const groups = new Map();
  const rows = db.prepare(`
    SELECT id, street, suburb, state, lat, lng FROM displays
    WHERE status = 'approved' AND season = ? AND street IS NOT NULL AND suburb IS NOT NULL AND state IS NOT NULL
  `).all(season);
  for (const r of rows) {
    const name = streetName(r.street);
    if (!name) continue;
    const key = streetKey(name, r.suburb, r.state);
    if (!groups.has(key)) groups.set(key, { key, name, suburb: r.suburb, state: r.state, ids: [], lat: 0, lng: 0 });
    const g = groups.get(key);
    g.ids.push(r.id);
    g.lat += r.lat;
    g.lng += r.lng;
  }
  for (const g of groups.values()) {
    g.lat /= g.ids.length;
    g.lng /= g.ids.length;
  }
  return groups;
}

function publicStreet(row, groups) {
  const ids = groups.get(row.key)?.ids || [];
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    suburb: row.suburb,
    state: row.state,
    note: row.note,
    lat: row.lat,
    lng: row.lng,
    lines: row.lines ? JSON.parse(row.lines) : [],
    displayIds: ids,
    season: row.season,
  };
}

/** Light streets for a season, with the listed displays on each. */
export function listStreets(season = currentSeason()) {
  const groups = displayStreets(season);
  return db.prepare('SELECT * FROM streets WHERE season = ? ORDER BY state, suburb, name').all(season)
    .map((row) => publicStreet(row, groups));
}

export function getStreet(id) {
  const row = db.prepare('SELECT * FROM streets WHERE id = ?').get(id);
  return row ? publicStreet(row, displayStreets(row.season)) : null;
}

/** Light streets in one suburb, this season. */
export function streetsIn(state, suburb, season = currentSeason()) {
  return listStreets(season).filter((s) => s.state === state && s.suburb.toLowerCase() === suburb.toLowerCase());
}

/**
 * Adds a moderator-marked street. Looks up its shape; throws StreetError if it can't be found.
 */
export class StreetError extends Error {}
export async function addStreet({ name, suburb, state, note = '' }, userId, season = currentSeason()) {
  const clean = streetName(`1 ${name}`) || name.trim();
  let shape;
  try {
    shape = await streetGeometry(clean, suburb.trim(), state);
  } catch {
    throw new StreetError('The street lookup isn’t responding. Try again in a minute.');
  }
  if (!shape) throw new StreetError(`Couldn’t find ${clean} in ${suburb.trim()}, ${state} on OpenStreetMap. Check the spelling of the street and suburb.`);

  const key = streetKey(clean, suburb, state);
  const existing = db.prepare('SELECT * FROM streets WHERE season = ? AND key = ?').get(season, key);
  if (existing?.kind === 'manual') throw new StreetError(`${clean} in ${existing.suburb} is already a light street.`);
  const values = [clean, suburb.trim(), state, note.trim(), shape.lat, shape.lng, shape.lines.length ? JSON.stringify(shape.lines) : null];
  if (existing) {
    // It was found automatically; a moderator marking it takes it over (and keeps it if houses drop off).
    db.prepare(`UPDATE streets SET kind = 'manual', name = ?, suburb = ?, state = ?, note = ?, lat = ?, lng = ?, lines = ?, created_by = ? WHERE id = ?`)
      .run(...values, userId, existing.id);
    return getStreet(existing.id);
  }
  const { lastInsertRowid } = db.prepare(`
    INSERT INTO streets (kind, key, name, suburb, state, note, lat, lng, lines, season, created_at, created_by)
    VALUES ('manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(key, ...values, season, Date.now(), userId);
  return getStreet(Number(lastInsertRowid));
}

// ---- Keeping automatic streets in step with the displays ----

let syncing = Promise.resolve();
let syncTimer = null;

async function syncNow(log) {
  const season = currentSeason();
  const groups = displayStreets(season);
  const rows = db.prepare('SELECT id, kind, key FROM streets WHERE season = ?').all(season);
  const byKey = new Map(rows.map((r) => [r.key, r]));

  for (const r of rows) {
    if (r.kind === 'auto' && (groups.get(r.key)?.ids.length || 0) < AUTO_MIN) db.prepare('DELETE FROM streets WHERE id = ?').run(r.id);
  }
  for (const g of groups.values()) {
    if (g.ids.length < AUTO_MIN || byKey.has(g.key)) continue;
    let shape = null;
    try {
      shape = await streetGeometry(g.name, g.suburb, g.state);
    } catch (err) {
      log?.warn({ err }, `street lookup failed for ${g.key}`);
    }
    // Without a shape from OpenStreetMap, the label goes in the middle of the houses.
    const lat = shape?.lat ?? g.lat;
    const lng = shape?.lng ?? g.lng;
    db.prepare(`
      INSERT OR IGNORE INTO streets (kind, key, name, suburb, state, lat, lng, lines, season, created_at)
      VALUES ('auto', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(g.key, g.name, g.suburb, g.state, lat, lng, shape?.lines.length ? JSON.stringify(shape.lines) : null, season, Date.now());
  }
}

/** Re-checks automatic streets soon (call after displays are approved, edited, taken down or deleted). */
export function syncAutoStreets(log) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncing = syncing.then(() => syncNow(log)).catch((err) => log?.error({ err }, 'street sync failed'));
  }, 1500);
  syncTimer.unref?.();
}

/** For tests: run a sync straight away and wait for it. */
export function syncAutoStreetsNow(log) {
  syncing = syncing.then(() => syncNow(log));
  return syncing;
}

/** Marks a street at a point picked on the map, for streets OpenStreetMap doesn't have yet. */
export function addStreetAt({ name, suburb, state, note = '', lat, lng }, userId, season = currentSeason()) {
  const clean = streetName(`1 ${name}`) || name.trim();
  const key = streetKey(clean, suburb, state);
  const existing = db.prepare('SELECT * FROM streets WHERE season = ? AND key = ?').get(season, key);
  if (existing?.kind === 'manual') throw new StreetError(`${clean} in ${existing.suburb} is already a light street.`);
  if (existing) db.prepare('DELETE FROM streets WHERE id = ?').run(existing.id);
  const { lastInsertRowid } = db.prepare(`
    INSERT INTO streets (kind, key, name, suburb, state, note, lat, lng, lines, season, created_at, created_by)
    VALUES ('manual', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(key, clean, suburb.trim(), state, note.trim(), lat, lng, season, Date.now(), userId);
  return getStreet(Number(lastInsertRowid));
}
