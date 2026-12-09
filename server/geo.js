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

async function cachedFetch(key, url) {
  const hit = getCache.get(key);
  if (hit && Date.now() - hit.created_at < CACHE_MS) return JSON.parse(hit.value);

  const json = await throttled(async () => {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en-AU' },
      signal: AbortSignal.timeout(8000),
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
