// The Santa Tracker page: a world map with day and night, Santa's sleigh following midnight
// west around the world on Christmas Eve, and a lot of penguins and elves.
// Add ?demo to watch the whole night in about four minutes on any day.
import { h, api } from './dom.js';
import { mountFestoon } from './lights.js';
import { buildJourney, santaAt, nightPolygon, christmasMidnight } from './santa-route.js';
import * as art from './santa-art.js';

mountFestoon(document.getElementById('festoon'));
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);
const COLORS = ['red', 'amber', 'green', 'blue', 'pink'];
const PRESENTS_PER_STOP = 18_000_000; // a made-up but very busy number

// Drawings that sit in the page itself.
for (const el of document.querySelectorAll('[data-art]')) el.innerHTML = art[el.dataset.art];

// ---------- The clock (real, or a sped-up demo) ----------
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');
const DEMO_MS = 4 * 60_000;
let journey = buildJourney(new Date().getFullYear());
let clock = () => Date.now();

// ---------- Map ----------
const map = L.map('santaMap', {
  worldCopyJump: false, minZoom: 2, maxZoom: 9, zoomSnap: 0.5, attributionControl: true,
  maxBounds: [[-85, -900], [85, 540]], maxBoundsViscosity: 0.8,
}).setView([25, journey.stops[0].lng], 2.5);
const pane = (name, z) => { map.createPane(name).style.zIndex = z; return name; };
pane('night', 350);
pane('deco', 600);
pane('stops', 620);
pane('santa', 660);

const night = L.polygon([], { pane: 'night', className: 'night', interactive: false });
night.addTo(map);
const trail = L.polyline([], { pane: 'stops', className: 'sleigh-trail', interactive: false }).addTo(map);
const sleigh = L.marker([0, 0], {
  pane: 'santa', keyboard: false, title: 'Santa’s sleigh',
  icon: L.divIcon({ className: 'sleigh-marker', html: `<span class="sleigh-art">${art.sleigh}</span>`, iconSize: [150, 48], iconAnchor: [75, 24] }),
}).addTo(map);

// The workshop and penguins, repeated on each copy of the world the route crosses.
for (const k of [-1, 0]) {
  L.marker([80.5, -40 + k * 360], {
    pane: 'deco', interactive: false, keyboard: false,
    icon: L.divIcon({ className: 'deco-marker', html: `<span class="workshop">${art.workshop}</span><span class="map-elf">${art.elfWave}</span>`, iconSize: [110, 70], iconAnchor: [55, 60] }),
  }).addTo(map);
  [[-73, -150], [-75, -60], [-71, 10], [-74, 75], [-72, 140], [-76, 175]].forEach(([lat, lng], i) => {
    L.marker([lat, lng + k * 360], {
      pane: 'deco', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'deco-marker', html: `<span class="map-penguin" style="animation-delay:${-i * 0.37}s">${art.penguin}</span>`, iconSize: [30, 40], iconAnchor: [15, 38] }),
    }).addTo(map);
  });
}

// ---------- Stops ----------
let stopMarkers = [];
function drawStops() {
  for (const m of stopMarkers) map.removeLayer(m.marker);
  stopMarkers = journey.stops.map((s, i) => {
    const marker = L.marker([s.lat, s.lng], {
      pane: 'stops', keyboard: false,
      icon: L.divIcon({ className: `stop ${s.displayId ? 'stop--lights' : ''}`, html: '<i></i>', iconSize: [12, 12] }),
    });
    marker.bindTooltip(s.displayId ? `${s.name}, ${s.place}` : `${s.name}, ${s.country}`, { direction: 'top', offset: [0, -6] });
    if (s.displayId) marker.on('click', () => { location.href = `/?d=${s.displayId}`; });
    marker.addTo(map);
    return { marker, stop: s, color: COLORS[i % COLORS.length], delivered: false };
  });
}

function markDelivered(upTo) {
  stopMarkers.forEach((m, i) => {
    const delivered = i < upTo;
    if (delivered === m.delivered) return;
    m.delivered = delivered;
    m.marker.setIcon(delivered
      ? L.divIcon({ className: `stop is-delivered ${m.stop.displayId ? 'stop--lights' : ''}`, html: `<span class="drop">${art.present(m.color)}</span>`, iconSize: [22, 22], iconAnchor: [11, 18] })
      : L.divIcon({ className: `stop ${m.stop.displayId ? 'stop--lights' : ''}`, html: '<i></i>', iconSize: [12, 12] }));
  });
}

// ---------- Following ----------
let following = true;
const followBtn = $('followBtn');
function setFollowing(on) {
  following = on;
  followBtn.setAttribute('aria-pressed', String(on));
  followBtn.textContent = on ? 'Following Santa' : 'Follow Santa';
  if (on) map.panTo(sleigh.getLatLng(), { animate: !REDUCED });
}
followBtn.addEventListener('click', () => setFollowing(!following));
map.on('dragstart', () => { if (following) setFollowing(false); });

// ---------- Words ----------
const timeIn = (tz, at) => new Intl.DateTimeFormat('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(at);
function inWords(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400);
  const hh = Math.floor((s % 86400) / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (d) return `${d}d ${hh}h ${mm}m`;
  if (hh) return `${hh}h ${mm}m ${ss}s`;
  if (mm) return `${mm}m ${ss}s`;
  return `${ss}s`;
}
const placeOf = (s) => (s.displayId ? `${s.name} in ${s.place}` : `${s.name}, ${s.country}`);

const ELF_LINES = [
  'Rudolph’s nose is at full brightness. Ready for take-off!',
  'Fun fact: these penguins came all the way from Antarctica just to wave him off.',
  'Santa follows midnight, so he reaches every home around 12 o’clock, local time.',
  'Over Australia he flies right over the Christmas lights on our map. Look for the bulbs!',
  'The sleigh runs on cookies and carrots. Please leave both.',
  'Australian kids: it’s summer, so a cold drink for the reindeer goes down a treat.',
  'Elf tip: the sooner you’re asleep, the sooner he can come.',
  'Every present on the map is a stop he has already made tonight.',
  'Candy canes were invented to keep elves’ hands busy. Probably.',
];
let elfLine = 0;
function nextElfLine(text) {
  const el = $('elfSays');
  el.textContent = text || ELF_LINES[elfLine++ % ELF_LINES.length];
  const bubble = $('elfBubble');
  bubble.classList.remove('pop');
  void bubble.offsetWidth;
  bubble.classList.add('pop');
}
nextElfLine();
setInterval(() => nextElfLine(), 12_000);

// ---------- Update ----------
let lastDone = -1;
let lastNight = 0;
function stat(label, value, sub) {
  return h('li', { class: 'stat-tag' }, h('span', { class: 'stat-label' }, label), h('strong', null, value), sub ? h('small', null, sub) : null);
}

function update() {
  const now = clock();
  if (!DEMO && now > journey.landing && new Date(now).getMonth() === 0) journey = buildJourney(new Date(now).getFullYear());
  const s = santaAt(journey, now);
  const status = $('status');
  const countdown = $('countdown');

  sleigh.setLatLng([s.lat, s.lng]);
  sleigh.getElement()?.classList.toggle('is-west', s.east === false || s.phase !== 'flying');
  sleigh.getElement()?.classList.toggle('is-home', s.phase !== 'flying');

  if (s.done !== lastDone) {
    markDelivered(s.done);
    const visited = journey.stops.slice(0, s.done).map((x) => [x.lat, x.lng]);
    trail.setLatLngs(s.phase === 'flying' ? [...visited, [s.lat, s.lng]] : visited);
    if (s.done > lastDone && lastDone >= 0 && s.last) {
      const fresh = journey.stops.slice(lastDone, s.done);
      const log = $('log');
      log.querySelector('.log-empty')?.remove();
      for (const stop of fresh) {
        log.prepend(h('li', null, h('span', { class: 'log-gift', 'aria-hidden': 'true' }), h('strong', null, placeOf(stop)),
          h('small', null, ` at ${timeIn(stop.tz, stop.at)} local time`)));
        log.firstChild.querySelector('.log-gift').innerHTML = art.present(COLORS[(journey.stops.indexOf(stop)) % COLORS.length]);
        if (stop.displayId) nextElfLine(`Santa just flew over ${stop.name} in ${stop.place}! Those lights must look amazing from up there.`);
      }
      while (log.children.length > 8) log.lastChild.remove();
    }
    lastDone = s.done;
  } else if (s.phase === 'flying') {
    const pts = trail.getLatLngs();
    if (pts.length) { pts[pts.length - 1] = L.latLng(s.lat, s.lng); trail.setLatLngs(pts); }
  }

  if (now - lastNight > (DEMO ? 2_000 : 60_000)) {
    night.setLatLngs(nightPolygon(now, -900, 540, 3));
    lastNight = now;
  }
  if (following && s.phase === 'flying') map.panTo([s.lat, s.lng], { animate: false });

  const stats = [];
  if (s.phase === 'before') {
    status.textContent = 'Santa is at the North Pole, packing the sleigh.';
    countdown.hidden = false;
    countdown.textContent = `Take-off in ${inWords(journey.takeoff - now)}`;
    stats.push(stat('First stop', `${s.next.name}, ${s.next.country}`, `at midnight, ${new Date(s.next.at).toLocaleString('en-AU', { weekday: 'short', hour: 'numeric', minute: '2-digit' })} your time`));
    stats.push(stat('Stops tonight', journey.stops.length.toLocaleString('en-AU'), 'including Christmas lights on our map'));
  } else if (s.phase === 'after') {
    status.textContent = 'Santa is home at the North Pole, having a well-earned nap. Merry Christmas!';
    countdown.hidden = false;
    const nextYear = buildJourney(new Date(now).getFullYear() + 1);
    countdown.textContent = DEMO ? 'That’s the whole night! The demo starts again in a moment.' : `Next take-off in ${inWords(nextYear.takeoff - now)}`;
    stats.push(stat('Presents delivered', (journey.stops.length * PRESENTS_PER_STOP).toLocaleString('en-AU')));
    stats.push(stat('Stops made', journey.stops.length.toLocaleString('en-AU')));
  } else {
    countdown.hidden = true;
    const where = s.over || s.last;
    status.textContent = s.over ? `Santa is over ${placeOf(s.over)} right now.` : s.next ? `Santa is flying to ${placeOf(s.next)}.` : 'Santa is heading home to the North Pole.';
    const gap = s.next && s.last ? (now - s.last.at) / (s.next.at - s.last.at) : 0;
    stats.push(stat('Presents delivered', Math.floor((s.done - 1 + Math.min(1, gap)) * PRESENTS_PER_STOP + PRESENTS_PER_STOP).toLocaleString('en-AU')));
    if (where) stats.push(stat('Last stop', placeOf(where), `${timeIn(where.tz, now)} there now`));
    if (s.next) stats.push(stat('Next stop', placeOf(s.next), `in ${inWords(s.next.at - now)}`));
    stats.push(stat('Stops made', `${s.done} of ${journey.stops.length}`));
  }
  $('stats').replaceChildren(...stats);
}

// ---------- When he reaches the visitor ----------
function yourTime() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let at;
  try { at = christmasMidnight(tz, journey.year); } catch { return; }
  const now = clock();
  $('yourTime').textContent = at > now
    ? `In your timezone (${tz.replace(/_/g, ' ')}) he arrives around midnight tonight, which is in ${inWords(at - now)}. Be asleep by then!`
    : `He’s already been to your timezone (${tz.replace(/_/g, ' ')}). Check under the tree!`;
}

// ---------- Penguin parade and snow ----------
function parade() {
  const strip = $('parade');
  const kinds = ['walk', 'walk', 'slide', 'walk', 'walk-back', 'walk', 'slide', 'walk-back'];
  kinds.forEach((kind, i) => {
    strip.append(h('span', {
      class: `parade-penguin parade-penguin--${kind}`,
      style: `animation-delay:${-i * 4.3}s; animation-duration:${kind === 'slide' ? 14 : 30 + (i % 3) * 6}s; --s:${0.8 + (i % 3) * 0.18}`,
    }));
    strip.lastChild.innerHTML = `<span class="waddle">${art.penguin}</span>`;
  });
  for (const [cls, drawing] of [['parade-elf parade-elf--a', art.elfGift], ['parade-elf parade-elf--b', art.elfWave]]) {
    strip.append(h('span', { class: cls }));
    strip.lastChild.innerHTML = drawing;
  }
}

function snow() {
  if (REDUCED) return;
  const canvas = $('snow');
  const ctx = canvas.getContext('2d');
  let flakes = [];
  function size() {
    canvas.width = innerWidth * devicePixelRatio;
    canvas.height = innerHeight * devicePixelRatio;
    const n = Math.round(Math.min(160, innerWidth / 9));
    flakes = Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2.6, v: 0.0006 + Math.random() * 0.0012, w: Math.random() * Math.PI * 2 }));
  }
  size();
  addEventListener('resize', size);
  (function frame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const f of flakes) {
      f.y += f.v;
      f.w += 0.02;
      if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
      const x = (f.x + Math.sin(f.w) * 0.008) * canvas.width;
      ctx.beginPath();
      ctx.arc(x, f.y * canvas.height, f.r * devicePixelRatio, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }());
}

// ---------- Start ----------
async function start() {
  const [config, data] = await Promise.all([
    api('/api/config').catch(() => ({})),
    api('/api/displays').catch(() => ({ displays: [] })),
  ]);
  if (config.tiles) {
    $('santaMap').classList.add(`tiles-${config.tiles.style === 'tint' ? 'tint' : 'invert'}`);
    L.tileLayer(config.tiles.url, { maxZoom: config.tiles.maxZoom, attribution: config.tiles.attribution, subdomains: 'abc' }).addTo(map);
  }
  journey = buildJourney(new Date().getFullYear(), data.displays || []);
  if (DEMO) {
    $('demoBadge').hidden = false;
    const from = journey.takeoff - 3 * 60_000;
    const span = journey.landing + 10 * 60_000 - from;
    const began = Date.now();
    clock = () => from + (((Date.now() - began) % DEMO_MS) / DEMO_MS) * span;
    $('demoBadge').textContent = `Demo: running ${Math.round(span / DEMO_MS)} times faster`;
  }
  drawStops();
  lastDone = -1;
  update();
  // Start the log quietly at wherever he is now.
  lastDone = santaAt(journey, clock()).done;
  map.setView(sleigh.getLatLng(), santaAt(journey, clock()).phase === 'flying' ? 3.5 : 2.5, { animate: false });
  yourTime();
  setInterval(() => {
    const before = lastDone;
    update();
    if (DEMO && lastDone < before) { // the demo looped: start the log and presents again
      $('log').replaceChildren(h('li', { class: 'log-empty' }, 'Nothing yet. He’s still at the workshop.'));
    }
  }, DEMO ? 200 : 1000);
  setInterval(yourTime, 30_000);
}

parade();
snow();
start();
