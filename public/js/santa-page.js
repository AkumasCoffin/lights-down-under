// The Santa Tracker page: Santa's sleigh following midnight west around the world on Christmas Eve,
// on our own drawn world map (santa-map.js), with day and night, penguins and elves.
// Before take-off the elves are still planning the route: they keep trying routes and keep the closest
// one so far. Visitors can also plan a route themselves and get a score (santa-flight.js).
// ?demo starts on the route planning.
import { h, api } from './dom.js';
import { mountFestoon } from './lights.js';
import { buildJourney, santaAt, christmasMidnight } from './santa-route.js';
import { drawWorld, project, nightPath, xmasBand, routePath, isNight, HEIGHT, WIDTH } from './santa-map.js';
import * as art from './santa-art.js';
import { simulate, bestRoute, score, rating, pickCities, PLAN_CITIES, nextIdea, judge, better, fly, cities as citiesById, ON_TIME, EARLY } from './santa-flight.js';

mountFestoon(document.getElementById('festoon'));
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);
const COLORS = ['red', 'amber', 'green', 'blue', 'pink'];
const PRESENTS_PER_STOP = 18_000_000; // a made-up but very busy number
const SVG_NS = 'http://www.w3.org/2000/svg';

for (const el of document.querySelectorAll('[data-art]')) el.innerHTML = art[el.dataset.art];

// ---------- The clock ----------
// Until Santa actually takes off, the map shows the elves planning his route; a button swaps
// between that and the real tracker. ?demo always starts with the planning.
const ASKED_DEMO = new URLSearchParams(location.search).has('demo');
let takeover = false; // true while the elves' planning or the visitor's planner has the map
let DEMO = false;
let journey = buildJourney(new Date().getFullYear());
let clock = () => Date.now();

// ---------- Placing things on the map ----------
const world = $('world');
const sleighEl = $('sleigh');
sleighEl.innerHTML = art.sleigh;
const pct = (lat, lng) => {
  const { x, y } = project(lat, lng);
  return { left: (x / WIDTH) * 100, top: (y / HEIGHT) * 100 };
};

function decorate() {
  const deco = $('worldDeco');
  const place = (cls, html, lat, lng, delay = 0) => {
    const { left, top } = pct(lat, lng);
    const el = h('span', { class: cls, style: `left:${left}%;top:${top}%;animation-delay:${delay}s` });
    el.innerHTML = html;
    deco.append(el);
  };
  place('deco-workshop', art.workshop, 79, 150);
  place('deco-elf', art.elfWave, 78.5, 166, -0.4);
  place('deco-elf deco-elf--b', art.elfGift, 78, 133, -1.1);
  [[-71, 20], [-72, 55], [-70.5, 100], [-73, 135], [-71.5, 165], [-72.5, -150], [-71, -110], [-73, -70]]
    .forEach(([lat, lng], i) => place('deco-penguin', art.penguin, lat, lng, -i * 0.31));
}

// ---------- Stops ----------
let stopEls = [];
function drawStops() {
  const g = $('stops');
  g.replaceChildren();
  stopEls = journey.stops.map((s, i) => {
    const { x, y } = project(s.lat, s.lng);
    const el = document.createElementNS(SVG_NS, 'g');
    el.setAttribute('class', `stop${s.displayId ? ' stop--lights' : ''}`);
    el.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    el.innerHTML = '<circle class="stop-dot" r="0.9"/>';
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = s.displayId ? `${s.name}, ${s.place}` : `${s.name}, ${s.country}`;
    el.append(title);
    if (s.displayId) el.addEventListener('click', () => { location.href = `/?d=${s.displayId}`; });
    g.append(el);
    return { el, stop: s, color: COLORS[i % COLORS.length], delivered: false };
  });
}

function markDelivered(upTo) {
  stopEls.forEach((m, i) => {
    const delivered = i < upTo;
    if (delivered === m.delivered) return;
    m.delivered = delivered;
    const title = m.el.querySelector('title');
    m.el.innerHTML = delivered
      ? `<g class="gift-drop"><use href="#gift" class="present--${m.color}" x="-2.6" y="-4.4" width="5.2" height="5.2"/></g>`
      : '<circle class="stop-dot" r="0.9"/>';
    m.el.append(title);
    m.el.classList.toggle('is-delivered', delivered);
  });
}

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
  'Over Australia he flies right over the Christmas lights on our map. Look for the gold bulbs!',
  'The sleigh runs on cookies and carrots. Please leave both.',
  'Australian kids: it’s summer, so a cold drink for the reindeer goes down a treat.',
  'Elf tip: the sooner you’re asleep, the sooner he can come.',
  'Every present on the map is a stop he has already made tonight.',
  'The dark part of the map is where it’s night right now. Santa only flies in the dark!',
];
let elfLine = 0;
function sayElf(text) {
  $('elfSays').textContent = text || ELF_LINES[elfLine++ % ELF_LINES.length];
  const bubble = $('elfBubble');
  bubble.classList.remove('pop');
  void bubble.offsetWidth;
  bubble.classList.add('pop');
}
sayElf();
setInterval(() => { if (!takeover) sayElf(); }, 12_000);

// ---------- Moving the sleigh: every frame, but only a transform ----------
let size = { w: 1, h: 1 };
new ResizeObserver(([entry]) => { size = { w: entry.contentRect.width, h: entry.contentRect.height }; }).observe(world);
let current = null;
function placeSleigh(lat, lng, east, flying) {
  // Before take-off and after landing, he's parked next to the workshop.
  // (Near the pole he'd be off the top of the map, so he's kept just inside it.)
  const { x, y } = flying ? project(Math.min(lat, 78), lng) : project(77.5, 185);
  sleighEl.style.transform = `translate(${((x / WIDTH) * size.w).toFixed(1)}px, ${((y / HEIGHT) * size.h).toFixed(1)}px)`;
  sleighEl.classList.toggle('is-west', !east || !flying);
  sleighEl.classList.toggle('is-home', !flying);
}

function frame() {
  if (takeover) { if (!REDUCED) requestAnimationFrame(frame); return; }
  const now = clock();
  const s = santaAt(journey, now);
  current = s;
  // A dashed line from the sleigh to where he's going next.
  $('routeNext').setAttribute('d', s.phase === 'flying' && s.next ? routePath([s, s.next]) : '');
  placeSleigh(s.lat, s.lng, s.east !== false, s.phase === 'flying');
  if (!REDUCED) requestAnimationFrame(frame);
}

// ---------- Everything else, a few times a second ----------
let lastDone = -1;
let lastNight = -Infinity;
let lastStats = '';
function stat(label, value, sub) {
  return h('li', { class: 'stat-tag' }, h('span', { class: 'stat-label' }, label), h('strong', null, value), sub ? h('small', null, sub) : null);
}

function setStats(stats) {
  const key = JSON.stringify(stats);
  if (key === lastStats) return;
  lastStats = key;
  $('stats').replaceChildren(...stats.map((x) => (x[0] === 'route' ? routeCard(x[1]) : stat(...x))));
}

function update() {
  if (takeover) return;
  const now = clock();
  const s = current || santaAt(journey, now);

  if (s.done !== lastDone) {
    markDelivered(s.done);
    $('routeDone').setAttribute('d', routePath(journey.stops.slice(0, Math.max(1, s.done))));
    if (s.done > lastDone && lastDone >= 0) {
      const log = $('log');
      log.querySelector('.log-empty')?.remove();
      for (const stop of journey.stops.slice(lastDone, s.done)) {
        const gift = h('span', { class: 'log-gift', 'aria-hidden': 'true' });
        gift.innerHTML = art.present(COLORS[journey.stops.indexOf(stop) % COLORS.length]);
        log.prepend(h('li', null, gift, h('strong', null, placeOf(stop)), h('small', null, ` at ${timeIn(stop.tz, stop.at)} local time`)));
        if (stop.displayId) sayElf(`Santa just flew over ${stop.name} in ${stop.place}! Those lights must look amazing from up there.`);
      }
      while (log.children.length > 8) log.lastChild.remove();
    }
    lastDone = s.done;
  }

  if (Math.abs(now - lastNight) > (DEMO ? 60_000 * 20 : 60_000)) {
    $('night').setAttribute('d', nightPath(now));
    for (const m of stopEls) m.el.classList.toggle('is-night', isNight(now, m.stop.lat, m.stop.lng));
    lastNight = now;
  }

  const stats = [];
  let status;
  let countdown = '';
  if (s.phase === 'before') {
    status = 'Santa is at the North Pole, packing the sleigh.';
    countdown = `Take-off in ${inWords(journey.takeoff - now)}`;
    stats.push(['First stop', `${s.next.name}, ${s.next.country}`, `at midnight there: ${new Date(s.next.at).toLocaleString('en-AU', { weekday: 'short', hour: 'numeric', minute: '2-digit' })} your time`]);
    stats.push(['Stops tonight', journey.stops.length.toLocaleString('en-AU'), 'including Christmas lights on our map']);
  } else if (s.phase === 'after') {
    status = 'Santa is home at the North Pole, having a well-earned nap. Merry Christmas!';
    countdown = `Next take-off in ${inWords(buildJourney(new Date(now).getFullYear() + 1).takeoff - now)}`;
    stats.push(['Presents delivered', (journey.stops.length * PRESENTS_PER_STOP).toLocaleString('en-AU')]);
    stats.push(['Stops made', journey.stops.length.toLocaleString('en-AU')]);
  } else {
    const where = s.over || s.last;
    status = s.over ? `Santa is over ${placeOf(s.over)} right now.` : s.next ? `Santa is flying to ${placeOf(s.next)}.` : 'Santa is heading home to the North Pole.';
    const gap = s.next && s.last ? Math.min(1, (now - s.last.at) / (s.next.at - s.last.at)) : 0;
    stats.push(['Presents delivered', Math.floor((s.done + gap) * PRESENTS_PER_STOP).toLocaleString('en-AU')]);
    if (where) stats.push(['Last stop', placeOf(where), `${timeIn(where.tz, now)} there now`]);
    if (s.next) stats.push(['Next stop', placeOf(s.next), `in ${inWords(s.next.at - now)}`]);
    stats.push(['Stops made', `${s.done} of ${journey.stops.length}`]);
  }
  // Only touch the page when something visible changed.
  const key = JSON.stringify([status, countdown, stats]);
  if (key !== lastStats) {
    lastStats = key;
    $('status').textContent = status;
    $('countdown').hidden = !countdown;
    $('countdown').textContent = countdown;
    $('stats').replaceChildren(...stats.map((x) => stat(...x)));
  }
}

// ---------- When he reaches the visitor ----------
function yourTime() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let at;
  try { at = christmasMidnight(tz, journey.year); } catch { return; }
  const now = Date.now();
  $('yourTime').textContent = at > now
    ? `In your timezone (${tz.replace(/_/g, ' ')}) he arrives around midnight, which is in ${inWords(at - now)}. Be asleep by then!`
    : `He’s already been to your timezone (${tz.replace(/_/g, ' ')}). Check under the tree!`;
}

// ---------- Penguin parade and snow ----------
function parade() {
  const strip = $('parade');
  const kinds = ['walk', 'walk', 'slide', 'walk', 'walk-back', 'walk', 'slide', 'walk-back'];
  kinds.forEach((kind, i) => {
    const el = h('span', {
      class: `parade-penguin parade-penguin--${kind}`,
      style: `animation-delay:${-i * 4.3}s; animation-duration:${kind === 'slide' ? 14 : 30 + (i % 3) * 6}s; --s:${0.8 + (i % 3) * 0.18}`,
    });
    el.innerHTML = `<span class="waddle">${art.penguin}</span>`;
    strip.append(el);
  });
  for (const [cls, drawing] of [['parade-elf parade-elf--a', art.elfGift], ['parade-elf parade-elf--b', art.elfWave]]) {
    const el = h('span', { class: cls });
    el.innerHTML = drawing;
    strip.append(el);
  }
  new ResizeObserver(([e]) => strip.style.setProperty('--w', `${e.contentRect.width}px`)).observe(strip);
}

function snow() {
  if (REDUCED) return;
  const canvas = $('snow');
  const ctx = canvas.getContext('2d');
  let flakes = [];
  function resize() {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    flakes = Array.from({ length: Math.round(Math.min(70, innerWidth / 18)) }, () => ({
      x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: 1 + Math.random() * 2.2, v: 0.4 + Math.random() * 0.9, w: Math.random() * 6.3,
    }));
  }
  resize();
  addEventListener('resize', resize);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  (function fall() {
    if (document.visibilityState === 'visible') {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      for (const f of flakes) {
        f.y += f.v;
        f.w += 0.02;
        if (f.y > canvas.height + 4) { f.y = -4; f.x = Math.random() * canvas.width; }
        const x = f.x + Math.sin(f.w) * 8;
        ctx.moveTo(x + f.r, f.y);
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    requestAnimationFrame(fall);
  }());
}

// ---------- The elves' planning, or the real thing ----------
function clearLog() {
  $('log').replaceChildren(h('li', { class: 'log-empty' }, 'Nothing yet. He’s still at the workshop.'));
}
/** Back to Santa's real route on the map (after the planning or the planner), from a fresh start. */
function showJourney() {
  takeover = false;
  $('ghosts').replaceChildren();
  $('stamp').hidden = true;
  $('simClock').hidden = true;
  $('xmasBand').setAttribute('hidden', '');
  $('routeNext').setAttribute('d', '');
  drawStops();
  current = santaAt(journey, clock());
  lastDone = -1;
  lastNight = -Infinity;
  lastStats = '';
  clearLog();
  update();
  lastDone = current.done;
}

function setMode(demo) {
  DEMO = demo;
  stopPractice();
  closePlanner(false);
  $('demoBadge').hidden = !demo;
  const btn = $('modeBtn');
  btn.textContent = demo ? 'Show the real tracker' : 'Watch the elves plan the route';
  btn.setAttribute('aria-pressed', String(demo));
  if (demo) {
    practice();
  } else {
    clock = () => Date.now();
    showJourney();
  }
  if (!demo && ASKED_DEMO) {
    const url = new URL(location.href);
    url.searchParams.delete('demo');
    history.replaceState(null, '', url);
  }
}

// ---------- Cities on the map, for the elves' tries and the planner ----------
const wait = (ms, token) => new Promise((resolve) => setTimeout(() => resolve(token.live), ms));
/** The clock in a city at a moment: "11pm, 24 Dec", "1:30am, 25 Dec". */
function timeText(ms, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const ampm = (parts.dayPeriod || '').toLowerCase().replace(/[^apm]/g, '');
  return `${parts.hour}${parts.minute === '00' ? '' : `:${parts.minute}`}${ampm}, ${parts.day} ${parts.month}`;
}
/** The planner flies the real night: Santa leaves the Pole at the real take-off, whenever it's played. */
const takeoffFor = () => journey.takeoff;
/** The take-off in the visitor's own time, to say when the pretend night begins. */
function takeoffWords() {
  const [time, date] = timeText(journey.takeoff).split(', ');
  return `${time} on ${date}`;
}

const hoursLate = (ms) => {
  const hrs = ms / 3600_000;
  return hrs < 1 ? `${Math.max(1, Math.round(ms / 60_000))} min late` : `${Math.round(hrs)} ${Math.round(hrs) === 1 ? 'hour' : 'hours'} late`;
};

function drawCities(list, onPick) {
  const g = $('stops');
  g.replaceChildren();
  stopEls = [];
  const els = new Map();
  for (const c of list) {
    const { x, y } = project(c.lat, c.lng);
    const el = document.createElementNS(SVG_NS, 'g');
    el.setAttribute('class', `city${onPick ? ' city--pick' : ''}`);
    el.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    const left = x > 320; // near the right edge, the name goes on the left
    el.innerHTML = `<circle class="city-hit" r="4.5"/><g class="city-mark"><circle class="city-dot" r="1.3"/></g><text class="city-label" x="${left ? -2.6 : 2.6}" y="1.2" text-anchor="${left ? 'end' : 'start'}"></text>`;
    el.querySelector('text').textContent = c.name;
    if (onPick) el.addEventListener('click', () => onPick(c));
    g.append(el);
    els.set(c.id, el);
  }
  return els;
}

function markCity(el, leg, i) {
  const mark = el.querySelector('.city-mark');
  el.classList.toggle('is-late', !leg.onTime);
  el.classList.toggle('is-ontime', leg.onTime);
  mark.innerHTML = leg.onTime
    ? `<g class="gift-drop"><use href="#gift" class="present--${COLORS[i % COLORS.length]}" x="-2.6" y="-4.4" width="5.2" height="5.2"/></g>`
    : '<circle class="late-dot" r="1.7"/>';
  el.querySelector('text').textContent = leg.onTime ? leg.city.name : `${leg.city.name}: ${hoursLate(leg.late)}`;
}

function flightView(els, onArrive) {
  let lastNightAt = -Infinity;
  // Each city's Christmas Eve night: it glows while Santa can visit (10pm to 12:30am there),
  // and shows as missed once that's gone by without him.
  const dues = citiesById([...els.keys()]).map((c) => [els.get(c.id), christmasMidnight(c.tz, journey.year)]);
  const clock = $('simClockTime');
  $('simClock').hidden = false;
  return {
    sleigh: (lat, lng, east) => placeSleigh(lat, lng, east, true),
    night(ms) {
      clock.textContent = `Your time: ${timeText(ms)}`;
      const band = xmasBand(ms, journey.year);
      $('xmasBand').toggleAttribute('hidden', !band);
      if (band) {
        $('xmasBand').querySelector('path').setAttribute('d', band.d);
        $('xmasBand').querySelector('text').setAttribute('x', band.x.toFixed(2));
      }
      if (Math.abs(ms - lastNightAt) < 60_000) return; // the shading itself needn't redraw for under a minute
      lastNightAt = ms;
      $('night').setAttribute('d', nightPath(ms));
      for (const [el, due] of dues) {
        if (el.classList.contains('is-ontime') || el.classList.contains('is-late')) continue; // Santa's been
        el.classList.toggle('is-xmas-now', ms >= due - EARLY && ms <= due + ON_TIME);
        el.classList.toggle('is-missed', ms > due + ON_TIME);
      }
    },
    trail: (points) => $('routeDone').setAttribute('d', routePath(points)),
    arrive(leg, i) {
      els.get(leg.city.id).classList.remove('is-xmas-now', 'is-missed');
      markCity(els.get(leg.city.id), leg, i);
      onArrive?.(leg, i);
    },
  };
}

/** The map as it is at take-off: the night, and where Christmas Eve night is. */
function showTakeoffSky() {
  $('night').setAttribute('d', nightPath(journey.takeoff));
  const band = xmasBand(journey.takeoff, journey.year);
  $('xmasBand').toggleAttribute('hidden', !band);
  if (band) {
    $('xmasBand').querySelector('path').setAttribute('d', band.d);
    $('xmasBand').querySelector('text').setAttribute('x', band.x.toFixed(2));
  }
}

// How fast the flight clock runs, from the 1x / 2x / 4x buttons by the clock.
let simSpeed = 1;
document.querySelectorAll('#simSpeed button').forEach((b) => b.addEventListener('click', () => {
  simSpeed = Number(b.dataset.speed);
  document.querySelectorAll('#simSpeed button').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
}));

function stamp(text, good) {
  const el = $('stamp');
  el.textContent = text;
  el.classList.toggle('stamp--good', good);
  el.hidden = false;
  el.classList.remove('stamp-in');
  void el.offsetWidth;
  el.classList.add('stamp-in');
}

function logLeg(leg, i) {
  const log = $('log');
  log.querySelector('.log-empty')?.remove();
  const gift = h('span', { class: 'log-gift', 'aria-hidden': 'true' });
  if (leg.onTime) gift.innerHTML = art.present(COLORS[i % COLORS.length]);
  else gift.classList.add('log-late');
  log.prepend(h('li', null, gift, h('strong', null, `${leg.city.name}, ${leg.city.country}`),
    h('small', null, leg.onTime ? ' on time' : ` ${hoursLate(leg.late)}`)));
  while (log.children.length > 8) log.lastChild.remove();
}

// ---------- The elves planning the route ----------
// They don't know it yet. Each try flies until the first city he'd be late to (then it's scrapped),
// the closest one so far is listed stop by stop beside the map, and they keep going: once one works, they look
// for a shorter one. How far they've got is kept in this browser, so it carries on next visit.
const PLANNING_KEY = 'ldu-santa-planning';
const PLAN_IDS = PLAN_CITIES.map((c) => c.id).join();
function loadPlanning() {
  try {
    const s = JSON.parse(localStorage.getItem(PLANNING_KEY));
    if (s && s.year === journey.year && s.cities === PLAN_IDS) return s;
  } catch { /* start again */ }
  return { year: journey.year, cities: PLAN_IDS, attempt: 0, failed: 0, best: null };
}
function savePlanning(state) {
  try { localStorage.setItem(PLANNING_KEY, JSON.stringify(state)); } catch { /* fine */ }
}

let practiceToken = null;
function stopPractice() {
  if (practiceToken) practiceToken.live = false;
  practiceToken = null;
}

const N_PLAN = PLAN_CITIES.length;
/** The closest route the elves have found so far, stop by stop. */
function routeCard(best) {
  const head = h('span', { class: 'stat-label' }, 'Closest route so far');
  if (!best) return h('li', { class: 'stat-tag route-card' }, head, h('strong', null, 'None yet'));
  const byId = new Map(PLAN_CITIES.map((c) => [c.id, c]));
  const works = best.firstLate === -1;
  const stops = best.ids.map((id, i) => {
    const c = byId.get(id);
    const how = works || i < best.firstLate ? 'ok' : i === best.firstLate ? 'late' : 'untried';
    return h('li', { class: `route-stop route-stop--${how}` },
      h('span', { class: 'route-name' }, c.name),
      h('span', { class: 'route-how' }, how === 'ok' ? 'on time' : how === 'late' ? (best.lateBy ? hoursLate(best.lateBy) : 'late') : 'not reached'));
  });
  return h('li', { class: 'stat-tag route-card' }, head,
    h('strong', null, works ? `All ${N_PLAN} on time` : `${best.reached} of ${N_PLAN} on time`),
    works ? h('small', null, `${best.km.toLocaleString('en-AU')} km. Looking for shorter.`) : null,
    h('ol', { class: 'route-stops' }, stops));
}

async function tryRoute(state, token) {
  takeover = true;
  $('stamp').hidden = true;
  $('routeDone').setAttribute('d', '');
  $('routeNext').setAttribute('d', '');
  clearLog();
  const idea = nextIdea(state);
  state.attempt++;
  savePlanning(state);
  const sim = simulate(idea.route, journey.year);
  const result = judge(sim);
  // Fly it only as far as the first city he'd be late to: that's where the elves give up on it.
  const shown = result.firstLate === -1 ? sim : { ...sim, legs: sim.legs.slice(0, result.firstLate + 1), end: sim.legs[result.firstLate].deliver };
  $('ghosts').replaceChildren();
  const els = drawCities(idea.route);
  let onTime = 0;
  const show = () => setStats([
    ['Trying route', `#${state.attempt.toLocaleString('en-AU')}`, `${idea.short}: ${onTime} on time so far`],
    ['Failed routes', state.failed.toLocaleString('en-AU')],
    ['route', state.best],
  ]);
  lastStats = '';
  show();
  $('status').textContent = `Route planning in progress: the elves are trying route ${state.attempt}.`;
  $('demoBadge').textContent = 'Route planning in progress';
  sayElf(`${idea.elf}: ${idea.say}`);
  const done = await fly(shown, flightView(els, (leg, i) => {
    if (leg.onTime) onTime++;
    show();
    logLeg(leg, i);
  }), token, { msPerHour: REDUCED ? 150 : 450, speed: () => simSpeed });
  if (!done) return false;

  const was = state.best;
  const closer = better(result, was);
  if (closer) state.best = { ids: idea.route.map((c) => c.id), ...result, lateBy: result.firstLate === -1 ? 0 : sim.legs[result.firstLate].late };
  const works = result.firstLate === -1;
  if (!works || !closer) state.failed++;
  savePlanning(state);
  if (works && closer && (!was || was.firstLate !== -1)) {
    stamp('It works!', true);
    sayElf(`Every city on time! ${idea.elf} found one that works. Now let’s see if there’s a shorter way round.`);
  } else if (works && closer) {
    stamp('Shorter!', true);
    sayElf(`Still every city on time, and ${(was.km - result.km).toLocaleString('en-AU')} km shorter. That’s our closest now.`);
  } else if (works) {
    stamp('Rejected', false);
    sayElf(`Every city on time, but ${(result.km - was.km).toLocaleString('en-AU')} km longer than our best one. Scrap it.`);
  } else {
    const late = sim.legs[result.firstLate];
    stamp('Rejected', false);
    sayElf(closer
      ? `Late to ${late.city.name}, ${hoursLate(late.late)}. But that’s the closest yet: ${result.reached} of ${N_PLAN} on time first.`
      : `Late to ${late.city.name}, ${hoursLate(late.late)}. Back to the drawing board.`);
  }
  lastStats = '';
  setStats([['Tried', `${state.attempt.toLocaleString('en-AU')} routes`], ['Failed routes', state.failed.toLocaleString('en-AU')], ['route', state.best]]);
  return wait(closer ? 3200 : 2000, token);
}

async function practice() {
  const token = { live: true };
  practiceToken = token;
  const state = loadPlanning();
  $('ghosts').replaceChildren();
  $('demoBadge').textContent = 'Route planning in progress';
  while (token.live) {
    if (!(await tryRoute(state, token))) return;
  }
}

// ---------- Plan Santa's route: the visitor's turn ----------
const LEVELS = [['Easy', 6], ['Normal', 10], ['Hard', 16]];
const BEST_KEY = (n) => `ldu-santa-route-best-${n}`;
const plan = { open: false, size: 10, cities: [], picks: [], state: 'picking', els: null, token: null, result: null, showBest: false };

function openPlanner() {
  stopPractice();
  takeover = true;
  plan.open = true;
  document.body.classList.add('is-planning');
  $('planPanel').hidden = false;
  $('demoBadge').hidden = true;
  $('stamp').hidden = true;
  $('ghosts').replaceChildren();
  clearLog();
  $('status').textContent = 'You’re planning Santa’s route.';
  sayElf('Your turn! Tap the cities in the order Santa should visit them.');
  newCities();
  document.querySelector('.tracker').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
}

function closePlanner(restart = true) {
  if (!plan.open) return;
  plan.open = false;
  if (plan.token) plan.token.live = false;
  document.body.classList.remove('is-planning');
  $('planPanel').hidden = true;
  $('planPanel').replaceChildren();
  if (restart) setMode(true);
}

function newCities() {
  plan.cities = pickCities(plan.size);
  resetPicks();
}

function resetPicks() {
  if (plan.token) plan.token.live = false;
  plan.picks = [];
  plan.state = 'picking';
  plan.result = null;
  plan.showBest = false;
  $('stamp').hidden = true;
  $('ghosts').replaceChildren();
  $('routeDone').setAttribute('d', '');
  $('routeNext').setAttribute('d', '');
  plan.els = drawCities(plan.cities, pickCity);
  $('simClock').hidden = true;
  if (plan.open) sayElf('Your turn! Tap the cities in the order Santa should visit them, whose clock is furthest along first.');
  showTakeoffSky();
  placeSleigh(0, 0, false, false);
  clearLog();
  renderPlan();
}

function pickCity(c) {
  if (plan.state !== 'picking' || plan.picks.includes(c)) return;
  plan.picks.push(c);
  drawPicks();
  renderPlan();
}

function undoPick() {
  if (plan.state !== 'picking') return;
  plan.picks.pop();
  drawPicks();
  renderPlan();
}

function drawPicks() {
  for (const c of plan.cities) {
    const el = plan.els.get(c.id);
    const n = plan.picks.indexOf(c) + 1;
    el.classList.toggle('is-picked', n > 0);
    el.querySelector('.city-mark').innerHTML = n
      ? `<circle class="city-num-bg" r="2.6"/><text class="city-num" y="1.15">${n}</text>`
      : '<circle class="city-dot" r="1.3"/>';
  }
  $('routeNext').setAttribute('d', plan.picks.length > 1 ? routePath(plan.picks) : '');
}

async function flyPlan() {
  if (plan.picks.length !== plan.cities.length) return;
  plan.state = 'flying';
  plan.token = { live: true };
  const token = plan.token;
  renderPlan();
  $('routeNext').setAttribute('d', '');
  for (const c of plan.cities) plan.els.get(c.id).querySelector('.city-mark').innerHTML = '<circle class="city-dot" r="1.3"/>';
  const sim = simulate(plan.picks, journey.year, journey.takeoff);
  const best = simulate(bestRoute(plan.cities, journey.year), journey.year, journey.takeoff);
  sayElf('Off he goes! Fingers crossed…');
  let waited = false;
  const view = flightView(plan.els, (leg, i) => {
    logLeg(leg, i);
    renderPlan(sim);
    if (waited) sayElf(`It’s Christmas Eve night in ${leg.city.name}! Presents delivered, off he goes again.`);
    waited = false;
  });
  // A long wait is the thing players miss, so say what he's waiting for.
  view.wait = (leg) => {
    const hrs = Math.round((leg.deliver - leg.arrive) / 3600_000);
    if (hrs >= 2) { waited = true; sayElf(`Santa’s in ${leg.city.name}, waiting ${hrs} hours for it to be Christmas Eve night there…`); }
  };
  const done = await fly(sim, view, token, { msPerHour: REDUCED ? 300 : 1200, speed: () => simSpeed });
  if (!done) return;
  placeSleigh(0, 0, false, false);
  const points = score(sim, best);
  let bestScore = 0;
  try {
    bestScore = Number(localStorage.getItem(BEST_KEY(plan.size))) || 0;
    if (points > bestScore) localStorage.setItem(BEST_KEY(plan.size), String(points));
  } catch { /* storage blocked */ }
  plan.result = { sim, best, points, newBest: points > bestScore, bestScore: Math.max(points, bestScore) };
  plan.state = 'done';
  stamp(`${points} / 100`, points >= 90);
  sayElf(points === 100 ? 'Perfect! Every city on time and not a kilometre wasted. Want a job at the North Pole?'
    : sim.onTime === sim.legs.length ? 'Every city on time! The elves’ route is a little shorter, though.'
      : lateTip(sim));
  renderPlan();
}

/** Which city should have come sooner, and why, from the first late stop. */
function lateTip(sim) {
  const i = sim.legs.findIndex((l) => !l.onTime);
  const late = sim.legs[i];
  const before = sim.legs.slice(0, i).find((l) => l.due > late.due);
  const count = sim.legs.length - sim.onTime;
  const lead = `He was late to ${count} ${count === 1 ? 'city' : 'cities'}.`;
  const when = `${late.city.name} needed him by 12:30am on the 25th, but he got there at ${timeText(late.deliver, late.city.tz)}, their time.`;
  if (!before) return `${lead} ${when} It was too far to reach in time: try a shorter hop to it.`;
  return `${lead} ${when} Its night comes before ${before.city.name}’s, so put ${late.city.name} sooner.`;
}

function toggleBest() {
  plan.showBest = !plan.showBest;
  $('ghosts').replaceChildren();
  if (plan.showBest) {
    const order = bestRoute(plan.cities, journey.year);
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', 'ghost ghost--best');
    path.setAttribute('d', routePath(order));
    $('ghosts').append(path);
    // The line alone hides the part that matters, the order, so number each city the elves' way.
    order.forEach((c, i) => {
      const { x, y } = project(c.lat, c.lng);
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', 'best-num');
      g.setAttribute('transform', `translate(${(x - 4).toFixed(2)},${(y - 4).toFixed(2)})`);
      g.innerHTML = `<circle r="2.4"/><text y="1.1">${i + 1}</text>`;
      $('ghosts').append(g);
    });
  }
  renderPlan();
}

const km = (n) => `${Math.round(n).toLocaleString('en-AU')} km`;

function renderPlan(liveSim) {
  const panel = $('planPanel');
  const btn = (label, onClick, { class: cls = '', ...attrs } = {}) => {
    const b = h('button', { type: 'button', class: `btn ${cls}`.trim(), ...attrs }, label);
    b.addEventListener('click', onClick);
    return b;
  };
  const head = h('div', { class: 'plan-head' }, h('h3', null, 'Plan Santa’s route'), btn('Back to the elves’ planning', () => closePlanner(), { class: 'plan-close' }));
  let bestScore = 0;
  try { bestScore = Number(localStorage.getItem(BEST_KEY(plan.size))) || 0; } catch { /* fine */ }

  if (plan.state === 'done') {
    const { sim, best, points, newBest } = plan.result;
    const copy = btn('Copy my score', async () => {
      const text = `I planned Santa’s route and scored ${points}/100 (${rating(points)}) on the Lights Down Under Santa Tracker! ${location.origin}/santa`;
      try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied!'; } catch { copy.textContent = 'Couldn’t copy'; }
    });
    panel.replaceChildren(...[head,
      h('div', { class: 'plan-score' }, h('strong', null, String(points)), h('span', null, 'out of 100')),
      h('p', { class: 'plan-rating' }, rating(points)),
      h('ul', { class: 'plan-facts' },
        h('li', null, `${sim.onTime} of ${sim.legs.length} cities on time`),
        h('li', null, `Your route: ${km(sim.km)}`),
        h('li', null, `The elves’ route: ${km(best.km)}`),
        h('li', null, newBest ? 'A new best score!' : `Your best on this level: ${plan.result.bestScore}`)),
      plan.showBest ? h('div', { class: 'plan-order' },
        h('h4', null, 'The elves’ order'),
        h('p', null, 'Each city’s own clock when Santa takes off. The further along it is, the sooner he goes there.'),
        h('ol', null, best.legs.map((l, i) => {
          const same = plan.picks[i] === l.city;
          return h('li', { class: same ? 'is-same' : 'is-diff' },
            h('span', null, l.city.name), h('small', null, `at take-off: ${timeText(takeoffFor(plan.cities), l.city.tz)}`),
            h('em', null, same ? 'same as yours' : `you had ${plan.picks[i].name}`));
        }))) : null,
      h('div', { class: 'plan-actions' },
        btn(plan.showBest ? 'Hide the elves’ route' : 'Show the elves’ route', toggleBest, { 'aria-pressed': String(plan.showBest) }),
        btn('Try these cities again', resetPicks),
        btn('New cities', newCities, { class: 'btn-primary' }),
        copy)].filter(Boolean));
    return;
  }

  const levels = h('div', { class: 'plan-levels', role: 'group', 'aria-label': 'How many cities' },
    ...LEVELS.map(([name, n]) => btn(`${name} (${n})`, () => { plan.size = n; newCities(); }, {
      class: 'plan-level', 'aria-pressed': String(plan.size === n), disabled: plan.state === 'flying' ? '' : null,
    })));
  const legs = liveSim ? new Map(liveSim.legs.map((l) => [l.city.id, l])) : new Map();
  const sorted = [...plan.cities].sort((a, b) => a.name.localeCompare(b.name));
  const list = h('ul', { class: 'plan-cities' }, ...sorted.map((c) => {
    const n = plan.picks.indexOf(c) + 1;
    const leg = plan.state === 'flying' ? legs.get(c.id) : null;
    const arrived = leg && plan.els.get(c.id).classList.contains(leg.onTime ? 'is-ontime' : 'is-late');
    const b = btn([
      h('span', { class: 'plan-num' }, n ? String(n) : ''),
      h('span', { class: 'plan-name' }, c.name, h('small', null, arrived ? (leg.onTime ? 'on time' : hoursLate(leg.late)) : `At take-off: ${timeText(takeoffFor(plan.cities), c.tz)}`)),
    ], () => pickCity(c), { class: `plan-city${n ? ' is-picked' : ''}${arrived ? (leg.onTime ? ' is-ontime' : ' is-late') : ''}`, disabled: n || plan.state !== 'picking' ? '' : null });
    return h('li', null, b);
  }));
  const left = plan.cities.length - plan.picks.length;
  const fly = btn(left ? `Pick ${left} more` : 'Fly it!', flyPlan, { class: 'btn-primary plan-fly', disabled: left || plan.state !== 'picking' ? '' : null });
  panel.replaceChildren(...[head,
    h('p', { class: 'plan-help' }, `Tap the cities in the order Santa should visit, on the map or in this list. Santa visits each one on Christmas Eve night, between 10pm and 12:30am their time. This plays out his real night: he leaves the North Pole at ${takeoffWords()}, your time. Under each city is its clock at that moment: go to the one whose clock is furthest along first.`),
    levels,
    list,
    h('div', { class: 'plan-actions' },
      btn('Undo', undoPick, { disabled: plan.picks.length && plan.state === 'picking' ? null : '' }),
      btn('Start again', resetPicks, { disabled: plan.state === 'picking' && plan.picks.length ? null : '' }),
      fly),
    h('details', { class: 'plan-hint' }, h('summary', null, 'Need a hint?'),
      h('p', null, 'Christmas starts first in places just west of the date line, like New Zealand, Japan and eastern Australia, then sweeps west through Asia, Europe and the Americas. Hawaii and Alaska get it last, even though they look close to Japan on the map. Under each city is its clock at take-off: a city on 9pm, 24 Dec is almost ready for him, one on 3am, 24 Dec still has most of a day to go. If Santa gets somewhere before 10pm he can wait, but he can’t go back in time. The map wraps round like the globe: when the gold Christmas Eve band runs off the left edge, it comes back in on the right.')),
    bestScore ? h('p', { class: 'plan-best' }, `Your best on this level: ${bestScore}`) : null].filter(Boolean));
}

// ---------- The countdown (before take-off) ----------
const cdLast = {};
function countdownTick() {
  const left = Math.max(0, journey.takeoff - Date.now());
  const s = Math.floor(left / 1000);
  const parts = {
    Days: [Math.floor(s / 86400), 'day'],
    Hours: [Math.floor((s % 86400) / 3600), 'hour'],
    Minutes: [Math.floor((s % 3600) / 60), 'minute'],
    Seconds: [s % 60, 'second'],
  };
  for (const [key, [n, word]] of Object.entries(parts)) {
    if (cdLast[key] === n) continue;
    const first = cdLast[key] === undefined;
    cdLast[key] = n;
    $(`cd${key}`).textContent = key === 'Days' ? String(n) : String(n).padStart(2, '0');
    $(`cd${key}Label`).textContent = n === 1 ? word : `${word}s`;
    // A little hop when a present's number ticks over (not every second, that would be too busy).
    if (!first && key !== 'Seconds' && !REDUCED) {
      const gift = $(`cd${key}`).closest('.cd-gift');
      gift.classList.remove('pop');
      void gift.offsetWidth;
      gift.classList.add('pop');
    }
  }
}

function countdownWords() {
  const at = new Date(journey.takeoff);
  const when = at.toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  $('cdWhen').textContent = `He leaves the North Pole on ${when}, your time.`;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let arrive;
  try { arrive = christmasMidnight(tz, journey.year); } catch { arrive = null; }
  const hours = arrive ? Math.round((arrive - journey.takeoff) / 3600_000) : null;
  $('cdYou').textContent = hours === null
    ? 'He reaches every home around midnight, local time.'
    : `He should get to you ${hours < 1 ? 'within the hour' : `about ${hours} ${hours === 1 ? 'hour' : 'hours'} later`}, around midnight. Best be asleep by then!`;
}

// Countdown first until take-off, then the live map. Checked every tick, so an open page switches by itself.
let layout = null;
function setLayout(countdown) {
  if (layout === countdown) return;
  const first = layout === null;
  layout = countdown;
  document.body.classList.toggle('is-countdown', countdown);
  document.body.classList.toggle('is-live', !countdown);
  if (countdown) {
    countdownWords();
    countdownTick();
    setMode(true); // the map at the bottom shows the elves planning the route
  } else {
    setMode(first && ASKED_DEMO); // from take-off: the real tracker
    if (!first) sayElf('Ho ho ho! He’s off! This is the real thing now.');
  }
}

// ---------- Start ----------
async function start() {
  const [data] = await Promise.all([
    api('/api/displays').catch(() => ({ displays: [] })),
    drawWorld($('worldSvg')),
  ]);
  journey = buildJourney(new Date().getFullYear(), data.displays || []);
  // A day and a half after he lands, start counting down to next Christmas.
  if (Date.now() > journey.landing + 36 * 3600_000) journey = buildJourney(journey.year + 1, data.displays || []);
  decorate();
  drawStops();
  setLayout(Date.now() < journey.takeoff);
  $('modeBtn').addEventListener('click', () => setMode(!DEMO));
  $('planBtn').addEventListener('click', openPlanner);
  // "Watch the elves plan the route" glides down to the map (it jumps for people who prefer less motion).
  document.querySelector('.cd-demo-link').addEventListener('click', (e) => {
    e.preventDefault();
    $('practice').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
  });
  if (REDUCED) setInterval(frame, 1000); else requestAnimationFrame(frame);
  setInterval(() => {
    setLayout(Date.now() < journey.takeoff);
    if (layout) countdownTick();
    const before = lastDone;
    update();
    if (DEMO && lastDone < before) clearLog();
  }, 250);
  yourTime();
  setInterval(yourTime, 30_000);
}

parade();
snow();
start();
