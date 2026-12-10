// The Santa Tracker page: Santa's sleigh following midnight west around the world on Christmas Eve,
// on our own drawn world map (santa-map.js), with day and night, penguins and elves.
// Add ?demo to watch the whole night in about four minutes on any day.
import { h, api } from './dom.js';
import { mountFestoon } from './lights.js';
import { buildJourney, santaAt, christmasMidnight } from './santa-route.js';
import { drawWorld, project, nightPath, routePath, isNight, HEIGHT, WIDTH } from './santa-map.js';
import * as art from './santa-art.js';

mountFestoon(document.getElementById('festoon'));
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);
const COLORS = ['red', 'amber', 'green', 'blue', 'pink'];
const PRESENTS_PER_STOP = 18_000_000; // a made-up but very busy number
const SVG_NS = 'http://www.w3.org/2000/svg';

for (const el of document.querySelectorAll('[data-art]')) el.innerHTML = art[el.dataset.art];

// ---------- The clock (real, or a sped-up practice run) ----------
// Until Santa actually takes off, the page plays the practice run by itself; a button swaps
// between that and the real tracker. ?demo always starts with the practice run.
const ASKED_DEMO = new URLSearchParams(location.search).has('demo');
const DEMO_MS = 4 * 60_000;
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
setInterval(() => sayElf(), 12_000);

// ---------- Moving the sleigh: every frame, but only a transform ----------
let size = { w: 1, h: 1 };
new ResizeObserver(([entry]) => { size = { w: entry.contentRect.width, h: entry.contentRect.height }; }).observe(world);
let current = null;
function frame() {
  const now = clock();
  const s = santaAt(journey, now);
  current = s;
  // A dashed line from the sleigh to where he's going next.
  $('routeNext').setAttribute('d', s.phase === 'flying' && s.next ? routePath([s, s.next]) : '');
  // Before take-off and after landing, he's parked next to the workshop.
  // (Near the pole he'd be off the top of the map, so he's kept just inside it.)
  const { x, y } = s.phase === 'flying' ? project(Math.min(s.lat, 78), s.lng) : project(77.5, 185);
  const px = (x / WIDTH) * size.w;
  const py = (y / HEIGHT) * size.h;
  sleighEl.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
  sleighEl.classList.toggle('is-west', s.east === false || s.phase !== 'flying');
  sleighEl.classList.toggle('is-home', s.phase !== 'flying');
  if (!REDUCED) requestAnimationFrame(frame);
}

// ---------- Everything else, a few times a second ----------
let lastDone = -1;
let lastNight = -Infinity;
let lastStats = '';
function stat(label, value, sub) {
  return h('li', { class: 'stat-tag' }, h('span', { class: 'stat-label' }, label), h('strong', null, value), sub ? h('small', null, sub) : null);
}

function update() {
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
    countdown = DEMO ? 'That’s the whole night! The demo starts again in a moment.' : `Next take-off in ${inWords(buildJourney(new Date(now).getFullYear() + 1).takeoff - now)}`;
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
  // During a practice run, the hero still counts down to the real take-off.
  if (DEMO) {
    const real = Date.now();
    countdown = real < journey.takeoff
      ? `This is a practice run. The real take-off is in ${inWords(journey.takeoff - real)}.`
      : real < journey.landing ? 'This is a practice run. Santa is really flying right now!' : 'This is a practice run of Santa’s night.';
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

// ---------- Practice run or the real thing ----------
function clearLog() {
  $('log').replaceChildren(h('li', { class: 'log-empty' }, 'Nothing yet. He’s still at the workshop.'));
}
function setMode(demo) {
  DEMO = demo;
  if (demo) {
    const from = journey.takeoff - 3 * 60_000;
    const span = journey.landing + 10 * 60_000 - from;
    const began = Date.now();
    clock = () => from + (((Date.now() - began) % DEMO_MS) / DEMO_MS) * span;
    $('demoBadge').textContent = `Practice run: the whole night, ${Math.round(span / DEMO_MS)} times faster`;
  } else {
    clock = () => Date.now();
  }
  $('demoBadge').hidden = !demo;
  const btn = $('modeBtn');
  btn.textContent = demo ? 'Show the real tracker' : 'Watch a practice run';
  btn.setAttribute('aria-pressed', String(demo));
  // Start fresh: presents, trail, log and night all follow the new clock.
  current = santaAt(journey, clock());
  lastDone = -1;
  lastNight = -Infinity;
  lastStats = '';
  clearLog();
  update();
  lastDone = current.done;
  if (!demo && ASKED_DEMO) {
    const url = new URL(location.href);
    url.searchParams.delete('demo');
    history.replaceState(null, '', url);
  }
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
    setMode(true); // the map at the bottom is the practice run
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
  // "Watch a practice run" glides down to the map (it jumps for people who prefer less motion).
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
