// Santa's journey and the day/night line. No DOM here, so it can be tested in Node.
//
// He reaches every stop at its local midnight going into Christmas Day: the timezone decides
// the order, so he starts in Kiribati (UTC+14) and finishes in American Samoa (UTC-11).
// Inside one timezone he works east to west, using the time until the next zone's midnight.
import { PLACES, STATE_TZ } from './santa-data.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NORTH_POLE_LAT = 84; // as far north as a world map shows

/** Minutes ahead of UTC for a timezone at a moment, from Intl (so daylight saving is right). */
export function offsetMinutes(tz, at) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - Math.floor(at / 1000) * 1000) / MIN);
}

/** The UTC moment it becomes Christmas Day in a timezone. */
export function christmasMidnight(tz, year) {
  return Date.UTC(year, 11, 25) - offsetMinutes(tz, Date.UTC(year, 11, 24, 12)) * MIN;
}

const validTz = (tz) => { try { offsetMinutes(tz, Date.now()); return true; } catch { return false; } };

/** Every stop for a year: the world's places plus a sample of the map's displays. */
export function buildJourney(year, displays = [], { maxDisplays = 60 } = {}) {
  const stops = PLACES.filter((p) => validTz(p[4])).map(([name, country, lat, lng, tz]) => ({ name, country, lat, lng, tz }));
  const lit = displays.filter((d) => STATE_TZ[d.state] && Number.isFinite(d.lat) && Number.isFinite(d.lng));
  const step = Math.max(1, Math.ceil(lit.length / maxDisplays));
  lit.sort((a, b) => a.id - b.id).filter((_, i) => i % step === 0).forEach((d) => stops.push({
    name: d.title, country: 'Australia', place: [d.suburb, d.state].filter(Boolean).join(', '),
    lat: d.lat, lng: d.lng, tz: STATE_TZ[d.state], displayId: d.id,
  }));

  // Group by the moment midnight arrives, then east to west inside each zone.
  const zones = new Map();
  for (const s of stops) {
    const at = christmasMidnight(s.tz, year);
    if (!zones.has(at)) zones.set(at, []);
    zones.get(at).push(s);
  }
  const starts = [...zones.keys()].sort((a, b) => a - b);
  const ordered = [];
  starts.forEach((start, zi) => {
    const list = zones.get(start);
    const meridian = (offsetMinutes(list[0].tz, start) / 60) * 15;
    const rel = (lng) => ((((lng - meridian) % 360) + 540) % 360) - 180; // longitude around the zone's own meridian
    list.sort((a, b) => rel(b.lng) - rel(a.lng));
    const span = (starts[zi + 1] ?? start + HOUR) - start;
    list.forEach((s, k) => ordered.push({ ...s, at: start + (span * k) / list.length }));
  });

  // Unwrap longitudes so the path never jumps across the map at the date line.
  for (let i = 1; i < ordered.length; i++) {
    let lng = ordered[i].lng;
    while (lng - ordered[i - 1].lng > 180) lng -= 360;
    while (lng - ordered[i - 1].lng < -180) lng += 360;
    ordered[i].lng = lng;
  }
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  const takeoff = first.at - 45 * MIN;
  const landing = last.at + 75 * MIN;
  return {
    year, stops: ordered, takeoff, landing,
    pole: { start: { lat: NORTH_POLE_LAT, lng: first.lng }, end: { lat: NORTH_POLE_LAT, lng: last.lng } },
  };
}

const HOVER = 0.35; // share of each gap he spends over the stop before flying on

/** Where Santa is at a moment: position, which way he faces, last and next stops, how far through. */
export function santaAt(j, now) {
  const { stops, takeoff, landing, pole } = j;
  if (now < takeoff) return { phase: 'before', lat: pole.start.lat, lng: pole.start.lng, done: 0, next: stops[0] };
  if (now >= landing) return { phase: 'after', lat: pole.end.lat, lng: pole.end.lng, done: stops.length, last: stops[stops.length - 1] };
  const lerp = (a, b, f) => ({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f });
  if (now < stops[0].at) {
    const f = (now - takeoff) / (stops[0].at - takeoff);
    return { phase: 'flying', ...lerp(pole.start, stops[0], f), east: stops[0].lng > pole.start.lng, done: 0, next: stops[0] };
  }
  // Last stop at or before now.
  let lo = 0;
  let hi = stops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (stops[mid].at <= now) lo = mid; else hi = mid - 1;
  }
  const here = stops[lo];
  const next = stops[lo + 1];
  if (!next) {
    const f = (now - here.at) / (landing - here.at);
    return { phase: 'flying', ...lerp(here, pole.end, f), east: pole.end.lng > here.lng, done: stops.length, last: here };
  }
  const gap = next.at - here.at;
  const f = Math.max(0, ((now - here.at) / gap - HOVER) / (1 - HOVER));
  return {
    phase: 'flying', ...lerp(here, next, f), east: next.lng > here.lng,
    done: lo + 1, last: here, next, over: f === 0 ? here : null,
  };
}

// ---------- Day and night ----------
// The line where the sun is setting or rising, from the sun's position (the method used by
// Leaflet.Terminator). Returns a polygon covering the night side, over the longitudes asked for.
const rad = Math.PI / 180;

function sunPosition(ms) {
  const jd = ms / 86_400_000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * rad;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const T = n / 36525;
  const eps = (23.43929111 - T * (46.836769 / 3600)) * rad;
  let alpha = Math.atan(Math.cos(eps) * Math.tan(lambda)) / rad;
  const delta = Math.asin(Math.sin(eps) * Math.sin(lambda)) / rad;
  const lq = Math.floor(lambda / rad / 90) * 90;
  const aq = Math.floor(alpha / 90) * 90;
  alpha += lq - aq;
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  return { alpha, delta, gmst };
}

export function nightPolygon(ms, fromLng = -540, toLng = 540, step = 2) {
  const { alpha, delta, gmst } = sunPosition(ms);
  const pts = [];
  for (let lng = fromLng; lng <= toLng; lng += step) {
    const ha = ((gmst + lng / 15) * 15 - alpha) * rad;
    const lat = Math.atan(-Math.cos(ha) / Math.tan(delta * rad)) / rad;
    pts.push([lat, lng]);
  }
  const pole = delta < 0 ? 90 : -90; // in December the sun is south, so the north is in the dark
  return [[pole, fromLng], ...pts, [pole, toLng]];
}

/** Where the sun is directly overhead (handy for tests and a sun marker). */
export function subsolarPoint(ms) {
  const { alpha, delta, gmst } = sunPosition(ms);
  let lng = alpha - gmst * 15;
  lng = ((((lng + 180) % 360) + 360) % 360) - 180;
  return { lat: delta, lng };
}
