// Christmas Eve: Santa's sleigh crosses the map from 6pm to midnight, east to west, passing over displays.
// Where he is comes from the clock alone, so everyone sees him in the same place at the same time.
// Add ?santa=demo to any map link to watch a two-minute run on any day.
import { h } from './dom.js';

const START_HOUR = 18;
const END_HOUR = 24;
const MAX_STOPS = 80;
const DEMO_MS = 120_000;

const SLEIGH_SVG = `<svg viewBox="0 0 96 40" aria-hidden="true">
  <path class="sl-rein" d="M30 22 Q42 14 56 18"/>
  <g class="sl-deer">
    <path d="M58 22c3-4 9-5 14-3l4-6 2 1-3 6c2 1 3 3 3 5h4l1 2-5 1c-1 3-3 4-6 4l1 6h-2l-2-5-6 0-2 5h-2l1-6c-2-1-3-3-2-7z"/>
    <path class="sl-antler" d="M74 13l-2-5M74 13l3-4M76 12l4-3"/>
  </g>
  <circle class="sl-nose" cx="82" cy="26" r="2.2"/>
  <path class="sl-body" d="M6 14h22c2 0 3 2 2 4l-3 9H10c-3 0-5-2-5-5z"/>
  <path class="sl-runner" d="M4 31h26c3 0 5-2 6-4"/>
  <circle class="sl-santa" cx="17" cy="10" r="5"/>
  <path class="sl-hat" d="M12 9c1-5 6-7 10-5l3 4z"/>
</svg>`;

/** Today's flight window, or a demo one starting now. */
function flightWindow(demo, now = new Date()) {
  if (demo) {
    const start = demo.start;
    return { start, end: start + DEMO_MS };
  }
  if (now.getMonth() !== 11 || now.getDate() !== 24) return null;
  const day = new Date(now.getFullYear(), 11, 24);
  return { start: day.getTime() + START_HOUR * 3600e3, end: day.getTime() + END_HOUR * 3600e3 };
}

/**
 * East to west through a sample of displays, starting over the Tasman and ending over the Indian Ocean.
 * Each stop gets a little hover time on top of the flying distance, so he lingers over the lights.
 */
function buildRoute(displays) {
  const pts = displays.filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng)).sort((a, b) => b.lng - a.lng || a.id - b.id);
  if (!pts.length) return null;
  const step = Math.max(1, Math.ceil(pts.length / MAX_STOPS));
  const stops = pts.filter((_, i) => i % step === 0);
  const first = stops[0];
  const last = stops[stops.length - 1];
  const route = [{ lat: first.lat + 1.5, lng: first.lng + 8 }, ...stops.map((d) => ({ lat: d.lat, lng: d.lng, d })), { lat: last.lat - 1.5, lng: last.lng - 8 }];
  const dist = (a, b) => Math.hypot((a.lat - b.lat), (a.lng - b.lng) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180));
  const legs = route.slice(1).map((p, i) => dist(route[i], p));
  const flying = legs.reduce((a, b) => a + b, 0);
  const hover = flying / Math.max(1, stops.length); // about half the evening is spent over the lights
  const weights = legs.map((len, i) => len + (route[i + 1].d ? hover : 0));
  const total = weights.reduce((a, b) => a + b, 0);
  return { route, legs, weights, total };
}

/** Where the sleigh is at progress p (0–1), which way it faces, and the display it last passed. */
function positionAt(r, p) {
  let t = Math.min(Math.max(p, 0), 1) * r.total;
  for (let i = 0; i < r.weights.length; i++) {
    const a = r.route[i];
    const b = r.route[i + 1];
    if (t <= r.weights[i] || i === r.weights.length - 1) {
      // Fly the leg, then hover over the stop for the rest of this leg's time.
      const f = r.legs[i] > 0 ? Math.min(1, t / r.legs[i]) : 1;
      const lat = a.lat + (b.lat - a.lat) * f;
      const lng = a.lng + (b.lng - a.lng) * f;
      const passed = f >= 1 ? b.d : a.d;
      return { lat, lng, east: b.lng > a.lng, passed: passed || null };
    }
    t -= r.weights[i];
  }
  const end = r.route[r.route.length - 1];
  return { lat: end.lat, lng: end.lng, east: false, passed: null };
}

export function startSanta(map, displays, { onOpen, reducedMotion } = {}) {
  const params = new URLSearchParams(location.search);
  const demo = params.get('santa') === 'demo' ? { start: Date.now() } : null;
  const route = buildRoute(displays);
  if (!route) return;

  const icon = L.divIcon({ className: 'santa-marker', html: `<span class="santa-sleigh">${SLEIGH_SVG}</span>`, iconSize: [96, 40], iconAnchor: [48, 20] });
  // His own layer, above the display markers and clusters.
  if (!map.getPane('santa')) map.createPane('santa').style.zIndex = 650;
  const marker = L.marker([0, 0], { icon, pane: 'santa', title: 'Santa’s sleigh', keyboard: false });
  const trail = L.polyline([], { pane: 'santa', className: 'santa-trail', interactive: false });
  let following = false;
  let flying = false; // while the map zooms in to him, don't interrupt it

  const text = h('span', { class: 'santa-text' });
  const followBtn = h('button', { class: 'btn santa-follow', type: 'button', 'aria-pressed': 'false' }, 'Follow Santa');
  const pill = h('div', { class: 'santa-pill', role: 'status', hidden: true },
    h('span', { class: 'santa-pill-icon', 'aria-hidden': 'true' }), text, followBtn);
  pill.querySelector('.santa-pill-icon').innerHTML = SLEIGH_SVG;
  document.querySelector('.stage').append(pill);

  followBtn.addEventListener('click', () => {
    following = !following;
    followBtn.setAttribute('aria-pressed', String(following));
    followBtn.textContent = following ? 'Stop following' : 'Follow Santa';
    if (!following) return;
    flying = true;
    map.once('moveend', () => { flying = false; });
    map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 8), { duration: reducedMotion ? 0 : 1.2, animate: !reducedMotion });
  });
  map.on('dragstart', () => {
    if (!following) return;
    following = false;
    followBtn.setAttribute('aria-pressed', 'false');
    followBtn.textContent = 'Follow Santa';
  });
  marker.on('click', () => { if (lastPassed) onOpen?.(lastPassed.id); });

  let lastPassed = null;
  let lastText = '';
  function setText(value, { passed = null } = {}) {
    const key = `${value}|${passed?.id ?? ''}`;
    if (key === lastText) return;
    lastText = key;
    text.replaceChildren(value);
    if (passed) {
      text.append(' ', h('button', { class: 'santa-link', type: 'button', onclick: () => onOpen?.(passed.id) }, passed.title));
    }
  }

  function tick() {
    const now = Date.now();
    if (demo && now > demo.start + DEMO_MS) demo.start = now; // the demo loops
    const win = flightWindow(demo, new Date(now));
    if (!win || now >= win.end) {
      pill.hidden = true;
      if (map.hasLayer(marker)) { map.removeLayer(marker); map.removeLayer(trail); }
      return;
    }
    pill.hidden = false;
    if (now < win.start) {
      followBtn.hidden = true;
      setText('Santa flies over the map tonight from 6pm. Keep an eye out!');
      return;
    }
    followBtn.hidden = false;
    const p = (now - win.start) / (win.end - win.start);
    const pos = positionAt(route, p);
    if (!map.hasLayer(marker)) { marker.addTo(map); trail.addTo(map); }
    marker.setLatLng([pos.lat, pos.lng]);
    marker.getElement()?.classList.toggle('is-east', pos.east);
    // A short sparkle trail behind him.
    const pts = [];
    for (let k = 12; k >= 0; k--) {
      const q = positionAt(route, p - k * 0.0015);
      pts.push([q.lat, q.lng]);
    }
    trail.setLatLngs(pts);
    if (pos.passed) lastPassed = pos.passed;
    setText(lastPassed ? `Santa just flew over ${lastPassed.suburb || 'the lights'}:` : 'Santa is on his way!', { passed: lastPassed });
    if (following && !flying) map.panTo([pos.lat, pos.lng], { animate: false });
  }

  tick();
  setInterval(tick, reducedMotion ? 5000 : demo ? 100 : 1000);
}
