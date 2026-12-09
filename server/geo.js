import { db } from './db.js';
import { config, inAustralia } from './config.js';

// Nominatim usage policy: max 1 request/second, identify the app, cache results.
// https://operations.osmfoundation.org/policies/nominatim/
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const USER_AGENT = `LightsDownUnder/1.0 (+${config.publicUrl})`;
const CACHE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_QUEUE = 20;

const STATES = {
  'New South Wales': 'NSW', Victoria: 'VIC', Queensland: 'QLD', 'Western Australia': 'WA',
  'South Australia': 'SA', Tasmania: 'TAS', 'Australian Capital Territory': 'ACT', 'Northern Territory': 'NT',
};

export class GeoBusyError extends Error {}

let chain = Promise.resolve();
let queued = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function throttled(fn) {
  if (queued >= MAX_QUEUE) return Promise.reject(new GeoBusyError('Address lookup is busy.'));
  queued++;
  const run = chain.then(fn);
  chain = run.catch(() => {}).then(() => sleep(1100));
  return run.finally(() => { queued--; });
}

const getCache = db.prepare('SELECT value, created_at FROM geocode_cache WHERE key = ?');
const putCache = db.prepare('INSERT OR REPLACE INTO geocode_cache (key, value, created_at) VALUES (?, ?, ?)');

/** Deletes cached lookups past their expiry, so unique searches can't grow the cache forever. */
export function purgeGeocodeCache() {
  db.prepare('DELETE FROM geocode_cache WHERE created_at < ?').run(Date.now() - CACHE_MS);
}

async function cachedFetch(key, url, timeoutMs = 8000) {
  const hit = getCache.get(key);
  if (hit && Date.now() - hit.created_at < CACHE_MS) return JSON.parse(hit.value);

  const json = await throttled(async () => {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en-AU' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    return res.json();
  });
  putCache.run(key, JSON.stringify(json), Date.now());
  return json;
}

function stateCode(address = {}) {
  const iso = address['ISO3166-2-lvl4'];
  if (iso?.startsWith('AU-')) return iso.slice(3);
  return STATES[address.state] || null;
}

function locality(address = {}) {
  return address.suburb || address.town || address.city_district || address.village
    || address.city || address.hamlet || address.municipality || null;
}

export async function searchPlaces(query) {
  const q = query.trim().replace(/\s+/g, ' ');
  const url = `${NOMINATIM}/search?format=jsonv2&addressdetails=1&countrycodes=au&limit=6&q=${encodeURIComponent(q)}`;
  const results = await cachedFetch(`s:${q.toLowerCase()}`, url);
  return results
    .map((r) => ({
      lat: Number(r.lat),
      lng: Number(r.lon),
      name: (r.address?.house_number && r.address?.road ? `${r.address.house_number} ${r.address.road}` : '')
        || r.name || locality(r.address) || r.display_name.split(',')[0],
      exact: Boolean(r.address?.house_number),
      suburb: locality(r.address),
      state: stateCode(r.address),
      postcode: r.address?.postcode || null,
      area: [locality(r.address), stateCode(r.address), r.address?.postcode]
        .filter((part, i, arr) => part && part !== r.name && arr.indexOf(part) === i)
        .join(' '),
      kind: r.addresstype || r.type,
    }))
    .filter((r) => inAustralia(r.lat, r.lng));
}

/**
 * Street address at a point, for filling in the form when someone drops the pin.
 * { street, exact, suburb, state, postcode, inAu }. exact = a house number was found.
 */
export async function reverseAddress(lat, lng) {
  const key = `ra:${lat.toFixed(5)},${lng.toFixed(5)}`;
  const url = `${NOMINATIM}/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat}&lon=${lng}`;
  const r = await cachedFetch(key, url);
  const a = r.address;
  if (r.error || !a) return { street: null, exact: false, suburb: null, state: null, postcode: null, inAu: null };
  if (a.country_code !== 'au') return { street: null, exact: false, suburb: null, state: null, postcode: null, inAu: false };
  const road = a.road || a.pedestrian || a.residential || a.footway || null;
  return {
    street: road ? [a.house_number, road].filter(Boolean).join(' ') : null,
    exact: Boolean(a.house_number && road),
    suburb: locality(a),
    state: stateCode(a),
    postcode: a.postcode || null,
    inAu: true,
  };
}

export async function reverseGeocode(lat, lng) {
  const key = `r:${lat.toFixed(4)},${lng.toFixed(4)}`;
  const url = `${NOMINATIM}/reverse?format=jsonv2&addressdetails=1&zoom=16&lat=${lat}&lon=${lng}`;
  try {
    const r = await cachedFetch(key, url);
    if (r.error || r.address?.country_code !== 'au') return { suburb: null, state: null, postcode: null, inAu: !r.address ? null : false };
    return { suburb: locality(r.address), state: stateCode(r.address), postcode: r.address.postcode || null, inAu: true };
  } catch {
    // Lookup failures shouldn't block a submission; moderators can still see the coordinates.
    return { suburb: null, state: null, postcode: null, inAu: null };
  }
}

const STATE_NAMES = Object.fromEntries(Object.entries(STATES).map(([name, code]) => [code, name]));
const kmBetween = (a, b) => {
  const r = Math.PI / 180;
  const x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r);
  const y = (b[0] - a[0]) * r;
  return Math.hypot(x, y) * 6371;
};

/**
 * The shape of a named street in a suburb, from OpenStreetMap. Only matches in that suburb count,
 * so a Maple Street across town is never picked.
 * { lines: [[[lat, lng], ...], ...], lat, lng, suburb } with lat/lng at the middle of the longest
 * stretch, or { lines: [], lat, lng, suburb } if only a point was found, or null if it isn't there.
 */
export async function streetGeometry(name, suburb, state) {
  const q = `${name}, ${suburb}, ${STATE_NAMES[state] || state}`;
  const url = `${NOMINATIM}/search?format=jsonv2&addressdetails=1&countrycodes=au&limit=10&polygon_geojson=1&polygon_threshold=0.00002&q=${encodeURIComponent(q)}`;
  const results = await cachedFetch(`st:${q.toLowerCase()}`, url, 20000);
  if (!Array.isArray(results)) return null;
  const want = suburb.trim().toLowerCase();
  const wantName = name.trim().toLowerCase();
  const here = results.filter((r) => (locality(r.address) || '').toLowerCase() === want && stateCode(r.address) === state);
  const roads = here.filter((r) => r.category === 'highway' && /LineString$/.test(r.geojson?.type || '')
    && String(r.name || r.address?.road || '').toLowerCase() === wantName);
  if (!roads.length) {
    const r = here.find((x) => String(x.address?.road || x.name || '').toLowerCase() === wantName);
    if (!r) return null;
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    return inAustralia(lat, lng) ? { lines: [], lat, lng, suburb: locality(r.address) } : null;
  }
  // A street is often several OSM ways; keep the ones near the first match.
  const first = [Number(roads[0].lat), Number(roads[0].lon)];
  const lines = [];
  for (const r of roads) {
    if (kmBetween(first, [Number(r.lat), Number(r.lon)]) > 3) continue;
    const parts = r.geojson.type === 'LineString' ? [r.geojson.coordinates] : r.geojson.coordinates;
    for (const part of parts) lines.push(part.map(([lng, lat]) => [Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6]));
  }
  const length = (line) => line.slice(1).reduce((km, p, i) => km + kmBetween(line[i], p), 0);
  const longest = lines.reduce((a, b) => (length(b) > length(a) ? b : a));
  const [lat, lng] = longest[Math.floor(longest.length / 2)];
  return inAustralia(lat, lng) ? { lines, lat, lng, suburb: locality(roads[0].address) } : null;
}
