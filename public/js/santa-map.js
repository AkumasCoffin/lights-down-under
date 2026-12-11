// The Santa Tracker's own drawn world map: one SVG, no map tiles.
// Miller projection, centred on the Pacific (left edge at 28°W, in the Atlantic) so Australia sits
// in the middle and Santa's westward route only crosses the edge once, between Europe and the Americas.
import { nightPolygon } from './santa-route.js';

export const LNG0 = -28;
const TOP = 84;
const BOTTOM = -78;
const rad = Math.PI / 180;
const miller = (lat) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * Math.max(-85, Math.min(85, lat)) * rad)) / rad;
const Y0 = miller(TOP);
export const HEIGHT = Y0 - miller(BOTTOM);
export const WIDTH = 360;

const wrap = (x) => ((x % 360) + 360) % 360;
/** Map units: x 0–360 from the left edge, y 0–HEIGHT from the top. */
export const project = (lat, lng) => ({ x: wrap(lng - LNG0), y: Y0 - miller(lat) });
const fmt = (n) => Math.round(n * 100) / 100;

// ---------- Land, from Natural Earth's 1:110m land (world-atlas TopoJSON) ----------
function landPath(topo) {
  const [sx, sy] = topo.transform.scale;
  const [tx, ty] = topo.transform.translate;
  const arcs = topo.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
  });
  const ring = (ids) => {
    const pts = [];
    ids.forEach((id, i) => {
      const a = id < 0 ? arcs[~id].slice().reverse() : arcs[id];
      pts.push(...(i ? a.slice(1) : a));
    });
    // Rings that cross the 180° line (Fiji, far-east Russia, Antarctica) jump by 360 there:
    // unwrap them so they stay in one piece. The land is drawn twice, 360 apart, to fill both edges.
    for (let i = 1; i < pts.length; i++) {
      let lng = pts[i][0];
      while (lng - pts[i - 1][0] > 180) lng -= 360;
      while (lng - pts[i - 1][0] < -180) lng += 360;
      pts[i] = [lng, pts[i][1]];
    }
    // A ring that goes right round the globe (Antarctica) is closed along the pole instead.
    const last = pts[pts.length - 1];
    if (Math.abs(last[0] - pts[0][0]) > 180) {
      const pole = pts.reduce((a, p) => a + p[1], 0) < 0 ? -89 : 89;
      pts.push([last[0], pole], [pts[0][0], pole]);
    }
    return `M${pts.map(([lng, lat]) => `${fmt(lng - LNG0)},${fmt(Y0 - miller(lat))}`).join('L')}Z`;
  };
  const out = [];
  for (const g of topo.objects.land.geometries) {
    const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
    for (const poly of polys) for (const r of poly) out.push(ring(r));
  }
  return out.join('');
}

function graticule() {
  let d = '';
  for (let lat = -60; lat <= 80; lat += 20) { const y = fmt(Y0 - miller(lat)); d += `M0,${y}H360`; }
  for (let x = 0; x <= 360; x += 30) d += `M${x},0V${fmt(HEIGHT)}`;
  return d;
}

/** The night side as a path, from the sun's position at that moment. */
export function nightPath(ms) {
  const pts = nightPolygon(ms, LNG0, LNG0 + 360, 2);
  return `M${pts.map(([lat, lng]) => `${fmt(lng - LNG0)},${fmt(Y0 - miller(lat))}`).join('L')}Z`;
}

/**
 * The strip of the world where it's Christmas Eve night, 10pm to 12:30am, at a moment: where Santa
 * has to be. Worked out from longitude (sun time), so it's close to the real timezones, not exact.
 * Returns { d, x } (the path and the middle of the widest piece), or null when it's nowhere.
 */
export function xmasBand(ms, year, fromHour = 22, toHour = 24.5) {
  const u = (ms - Date.UTC(year, 11, 24)) / 3600_000; // hours into 24 December, UTC
  const lo = Math.max(-180, 15 * (fromHour - u));
  const hi = Math.min(180, 15 * (toHour - u));
  if (hi <= lo) return null;
  // Split where the strip runs off the map's right edge and comes back on the left.
  const x0 = wrap(lo - LNG0);
  const x1 = x0 + (hi - lo);
  const pieces = x1 <= 360 ? [[x0, x1]] : [[x0, 360], [0, x1 - 360]];
  const H = fmt(HEIGHT);
  const widest = pieces.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  return { d: pieces.map(([a, b]) => `M${fmt(a)},0H${fmt(b)}V${H}H${fmt(a)}Z`).join(''), x: (widest[0] + widest[1]) / 2 };
}

/** Is it dark at this spot? Same maths as the night shading. */
export function isNight(ms, lat, lng) {
  const poly = nightPolygon(ms, lng, lng, 1);
  const edge = poly[1][0];
  return poly[0][0] > 0 ? lat > edge : lat < edge;
}

/** A path through the stops, split where it crosses the map's edge. */
export function routePath(points) {
  let d = '';
  let prev = null;
  for (const p of points) {
    const { x, y } = project(p.lat, p.lng);
    if (!prev) d += `M${fmt(x)},${fmt(y)}`;
    else if (Math.abs(x - prev.x) > 180) {
      // Leave by one edge and come back in at the other.
      const exitX = x > prev.x ? 0 : 360;
      const t = (exitX - prev.x) / ((x > prev.x ? x - 360 : x + 360) - prev.x);
      const yEdge = prev.y + (y - prev.y) * t;
      d += `L${exitX},${fmt(yEdge)}M${360 - exitX},${fmt(yEdge)}L${fmt(x)},${fmt(y)}`;
    } else d += `L${fmt(x)},${fmt(y)}`;
    prev = { x, y };
  }
  return d;
}

const SEA_LABELS = [
  ['Pacific Ocean', 8, -150, 4.2], ['Pacific Ocean', 5, 160, 3.4], ['Indian Ocean', -22, 78, 4.2],
  ['Atlantic Ocean', 22, -45, 3.6], ['Southern Ocean', -58, 120, 3.4], ['North Pole', 82.5, 120, 3],
];

/** Builds the SVG: ocean, graticule, land (with a soft shadow), night, routes, stops. */
export async function drawWorld(svg) {
  const topo = await fetch('/vendor/world/land-110m.json').then((r) => r.json());
  const land = landPath(topo);
  const H = fmt(HEIGHT);
  svg.setAttribute('viewBox', `0 0 360 ${H}`);
  svg.innerHTML = `
    <defs>
      <radialGradient id="sea" cx="50%" cy="45%" r="75%">
        <stop offset="0" stop-color="#14406b"/><stop offset="0.6" stop-color="#0d2c4f"/><stop offset="1" stop-color="#081b33"/>
      </radialGradient>
      <linearGradient id="snowland" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffffff"/><stop offset="0.55" stop-color="#e6eff9"/><stop offset="1" stop-color="#c9d9ec"/>
      </linearGradient>
      <pattern id="waves" width="12" height="7" patternUnits="userSpaceOnUse">
        <path d="M0 5q3-3 6 0t6 0" fill="none" stroke="#2a5f92" stroke-width="0.35" opacity="0.55"/>
      </pattern>
      <radialGradient id="vignette" cx="50%" cy="50%" r="70%">
        <stop offset="0.7" stop-color="#020814" stop-opacity="0"/><stop offset="1" stop-color="#020814" stop-opacity="0.55"/>
      </radialGradient>
      <path id="land" d="${land}"/>
      <clipPath id="frame"><rect width="360" height="${H}"/></clipPath>
      <symbol id="gift" viewBox="0 0 24 24">
        <rect class="present-box" x="3" y="9" width="18" height="13" rx="2"/>
        <rect class="present-lid" x="2" y="6.5" width="20" height="4.5" rx="1.5"/>
        <path class="present-ribbon" d="M12 6.5V22"/>
        <path class="present-bow" d="M12 6.5C8 1 4 5 8.5 6.5M12 6.5c4-5.5 8-1.5 3.5 0"/>
      </symbol>
    </defs>
    <g clip-path="url(#frame)">
      <rect width="360" height="${H}" fill="url(#sea)"/>
      <rect width="360" height="${H}" fill="url(#waves)"/>
      <path class="graticule" d="${graticule()}"/>
      <g class="land-shadow" transform="translate(0.7 1.1)"><use href="#land" x="-360"/><use href="#land"/><use href="#land" x="360"/></g>
      <g class="land"><use href="#land" x="-360"/><use href="#land"/><use href="#land" x="360"/></g>
      <g class="sea-labels">${SEA_LABELS.map(([t, lat, lng, size]) => {
        const { x, y } = project(lat, lng);
        return `<text x="${fmt(x)}" y="${fmt(y)}" font-size="${size}">${t}</text>`;
      }).join('')}</g>
      <path class="night" id="night"/>
      <g class="xmas-band" id="xmasBand" hidden><path/><text y="5.5">Christmas Eve night</text></g>
      <g id="ghosts"></g>
      <path class="route route--done" id="routeDone"/>
      <path class="route route--next" id="routeNext"/>
      <g id="stops"></g>
      <rect class="vignette" width="360" height="${H}" fill="url(#vignette)"/>
    </g>`;
}
