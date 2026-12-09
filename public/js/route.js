// Lights trail maths: the shortest order to visit a handful of stops, and map-app links.
// No DOM, so it runs in tests too.

export const MAX_STOPS = 10;

/** Straight-line distance in km between {lat, lng} points. */
export function km(a, b) {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * The order of `stops` that makes the shortest trip, starting from `start` if given
 * (e.g. where you are now), otherwise from whichever stop makes the trip shortest.
 * Exact (Held-Karp), which is instant for up to MAX_STOPS stops. Returns indexes into stops.
 */
export function bestOrder(stops, start = null) {
  const n = stops.length;
  if (n <= 1) return stops.map((_, i) => i);
  const d = stops.map((a) => stops.map((b) => km(a, b)));
  const full = (1 << n) - 1;
  const cost = Array.from({ length: 1 << n }, () => new Float64Array(n).fill(Infinity));
  const prev = Array.from({ length: 1 << n }, () => new Int8Array(n).fill(-1));
  for (let j = 0; j < n; j++) cost[1 << j][j] = start ? km(start, stops[j]) : 0;
  for (let mask = 1; mask <= full; mask++) {
    for (let j = 0; j < n; j++) {
      const here = cost[mask][j];
      if (!(mask & (1 << j)) || here === Infinity) continue;
      for (let k = 0; k < n; k++) {
        if (mask & (1 << k)) continue;
        const next = mask | (1 << k);
        const c = here + d[j][k];
        if (c < cost[next][k]) {
          cost[next][k] = c;
          prev[next][k] = j;
        }
      }
    }
  }
  let end = 0;
  for (let j = 1; j < n; j++) if (cost[full][j] < cost[full][end]) end = j;
  const order = [];
  for (let mask = full, j = end; j !== -1;) {
    order.push(j);
    const p = prev[mask][j];
    mask &= ~(1 << j);
    j = p;
  }
  return order.reverse();
}

/** Total straight-line km for stops in the given order (from start, if given). */
export function tripKm(ordered, start = null) {
  let total = start && ordered.length ? km(start, ordered[0]) : 0;
  for (let i = 1; i < ordered.length; i++) total += km(ordered[i - 1], ordered[i]);
  return total;
}

const ll = (p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/**
 * Google Maps directions through every stop, in order. With no start, Google starts from
 * wherever the phone is. Google allows up to 9 stops between start and finish.
 */
export function googleMapsUrl(ordered, start = null) {
  const qs = new URLSearchParams({ api: '1', travelmode: 'driving', destination: ll(ordered.at(-1)) });
  if (start) qs.set('origin', ll(start));
  const middle = ordered.slice(0, -1);
  if (middle.length) qs.set('waypoints', middle.map(ll).join('|'));
  return `https://www.google.com/maps/dir/?${qs.toString().replace(/%2C/g, ',').replace(/%7C/g, '|')}`;
}

/** Apple Maps directions to one stop. */
export const appleMapsUrl = (p) => `https://maps.apple.com/?daddr=${ll(p)}&dirflg=d`;

/** Trail keys: 'd12' is display 12, 's3' is light street 3. */
export const parseTrail = (text) => [...new Set(String(text || '').split(/[.,\s]+/).filter((k) => /^[ds]\d{1,9}$/.test(k)))].slice(0, MAX_STOPS);
