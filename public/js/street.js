// Light Up the Street: decorate each house, keep to the budget and the fuses, then switch on for the judges.
import { h } from './dom.js';
import { setUpPage, readBest, saveBest, REDUCED } from './games-common.js';
import { mountFinishNudge } from './player.js';
import {
  SLOTS, SLOT_IDS, ITEMS, COLOURS, STREETS, REQUESTS, powerOf, costOf, scoreHouse, streetScore, bestPossible, starsFor,
} from './street-rules.js';

setUpPage();
const $ = (id) => document.getElementById(id);

// ---------- Drawing ----------
const BULB = { red: '#ff4d57', amber: '#ffb547', green: '#3fd46a', blue: '#5fb8ff', pink: '#ff7bd5', warm: '#ffd89a', white: '#eef6ff', gold: '#ffcf5a', ice: '#9fdcff' };
const SCHEME = {
  multi: ['red', 'amber', 'green', 'blue', 'pink'], warm: ['warm'], blue: ['ice', 'white'], redgreen: ['red', 'green'], white: ['white'],
};

/** Bulbs spaced along a line through the points. `chase` makes them light up one after another. */
function bulbsAlong(points, scheme, spacing = 9, r = 2.4, chase = false) {
  const colours = SCHEME[scheme];
  let out = `<polyline class="wire" points="${points.map((p) => p.join(',')).join(' ')}"/>`;
  let n = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / spacing));
    for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
      const f = s / steps;
      const c = BULB[colours[n % colours.length]];
      const delay = chase ? n * 0.07 : (n % 7) * 0.17;
      out += `<circle class="bulb${chase ? ' bulb--chase' : ''}" cx="${(x0 + (x1 - x0) * f).toFixed(1)}" cy="${(y0 + (y1 - y0) * f).toFixed(1)}" r="${r}" style="--c:${c};--d:${delay.toFixed(2)}s"/>`;
      n++;
    }
  }
  return out;
}
const rectPoints = ([x, y, w, hgt]) => [[x - 2, y - 2], [x + w + 2, y - 2], [x + w + 2, y + hgt + 2], [x - 2, y + hgt + 2], [x - 2, y - 2]];
const starPath = (cx, cy, r) => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    d += `${i ? 'L' : 'M'}${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)}`;
  }
  return `${d}Z`;
};

/**
 * The houses: five Aussie styles. Each has its shape, and where its decorations go: the roofline the
 * lights follow, the eave icicles hang from, the top of the roof, and its windows.
 */
const STYLES = {
  cottage: {
    wall: 'M60 84h100v74H60z', walls: ['#e9d8b8', '#c9d6e3', '#e6c3b3'], roof: 'M46 88L110 36l64 52z', roofs: ['#7a3b2e', '#4b5563', '#3f5a4a'],
    roofLine: [[48, 86], [110, 34], [172, 86]], eave: [[48, 86], [172, 86]], peak: [110, 24], plusRoof: [110, 66],
    windows: [[72, 98, 22, 18], [126, 98, 22, 18]], door: [100, 120, 20, 38],
    extra: () => { let s = ''; for (let y = 90; y < 158; y += 6) s += `<path d="M60 ${y}h100"/>`; return `<g class="house-extra boards">${s}</g>`; },
  },
  brick: {
    wall: 'M58 96h104v62H58z', walls: ['#a5523a', '#b9664a', '#8f4a36'], roof: 'M46 100L78 62h64l32 38z', roofs: ['#5a5f6b', '#7a3b2e', '#43484f'],
    roofLine: [[48, 98], [78, 60], [142, 60], [172, 98]], eave: [[48, 98], [172, 98]], peak: [110, 50], plusRoof: [110, 80],
    windows: [[68, 108, 24, 18], [128, 108, 24, 18]], door: [100, 124, 20, 34],
    extra: () => { let s = ''; for (let y = 102; y < 158; y += 5) s += `<path d="M58 ${y}h104"/>`; return `<g class="house-extra mortar">${s}</g>`; },
  },
  queenslander: {
    wall: 'M56 70h108v62H56z', walls: ['#f4efe4', '#e8f0ea', '#f6ead8'], roof: 'M42 74L110 26l68 48z', roofs: ['#8d98a5', '#6f8f7a', '#a0563e'],
    roofLine: [[44, 72], [110, 24], [176, 72]], eave: [[44, 72], [176, 72]], peak: [110, 13], plusRoof: [110, 54],
    windows: [[66, 84, 20, 22], [134, 84, 20, 22]], door: [100, 96, 20, 36],
    behind: () => {
      let s = '<path class="lattice-bg" d="M58 132h104v26H58z"/>';
      for (let x = 58; x <= 162; x += 8) s += `<path class="lattice" d="M${x} 132l8 26M${x + 8} 132l-8 26"/>`;
      for (const x of [58, 84, 136, 162]) s += `<rect class="stilt" x="${x - 2}" y="132" width="4" height="26"/>`;
      return `<g class="house-extra">${s}<path class="stairs" d="M102 132h16l10 26h-16z"/></g>`;
    },
    // Corrugated iron: straight ridges from the roof's edge down to the gutter (drawn over the roof).
    roofExtra: () => {
      let s = '';
      for (let x = 48; x < 174; x += 5) s += `<path d="M${x} ${(74 - (1 - Math.abs(x - 110) / 68) * 48 + 2).toFixed(1)}V73"/>`;
      return `<g class="house-extra iron">${s}</g>`;
    },
  },
  shack: {
    wall: 'M58 96L162 80V158H58z', walls: ['#bfe3d6', '#cfe0f0', '#f3d9a4'], roof: 'M48 100L172 78v6L48 106z', roofs: ['#8d98a5', '#9aa5b1', '#7d8793'],
    roofLine: [[50, 98], [170, 77]], eave: [[50, 104], [170, 83]], peak: [158, 66], plusRoof: [110, 90],
    roofHit: 'M44 110L176 86V70L44 94z',
    windows: [[70, 112, 26, 16], [124, 106, 26, 16]], door: [104, 122, 18, 36],
    extra: () => { let s = ''; for (let x = 72; x < 162; x += 18) s += `<path d="M${x} ${96 - (x - 58) * 0.154}V158"/>`; return `<g class="house-extra boards">${s}</g>`; },
  },
  twostorey: {
    wall: 'M64 56h92v102H64z', walls: ['#efe6d2', '#e2e6ea', '#ead7c6'], roof: 'M52 60L110 22l58 38z', roofs: ['#3d434d', '#6b4a3a', '#4b5563'],
    roofLine: [[54, 58], [110, 20], [166, 58]], eave: [[54, 58], [166, 58]], peak: [110, 9], plusRoof: [110, 44],
    windows: [[74, 66, 18, 16], [128, 66, 18, 16], [74, 104, 18, 16], [128, 104, 18, 16]], door: [100, 126, 20, 32],
    extra: () => '<g class="house-extra"><path class="band" d="M64 94h92v4H64z"/></g>',
  },
};
const STYLE_IDS = Object.keys(STYLES);

/** The SVG for one decoration in one slot of a house of style S. */
function drawDecor(slot, d, S) {
  if (!d) return '';
  const x = slot === 'yardL' ? 33 : 187;
  const [px, py] = S.peak;
  switch (d.item) {
    case 'string':
      if (slot === 'roof') return bulbsAlong(S.roofLine, d.colour);
      if (slot === 'windows') return S.windows.map((w) => bulbsAlong(rectPoints(w), d.colour, 7, 2)).join('');
      return bulbsAlong([[8, 151], [212, 151]], d.colour, 10);
    case 'chase':
      return bulbsAlong(S.roofLine, 'multi', 6.5, 2.1, true);
    case 'icicles': {
      const [[x0, y0], [x1, y1]] = S.eave;
      let s = `<polyline class="wire" points="${x0},${y0} ${x1},${y1}"/>`;
      const n = Math.round((x1 - x0) / 6);
      for (let i = 0; i <= n; i++) {
        const ix = x0 + ((x1 - x0) * i) / n;
        const iy = y0 + ((y1 - y0) * i) / n;
        const len = 5 + ((i * 7) % 4) * 2.5;
        s += `<line class="icicle" x1="${ix.toFixed(1)}" y1="${iy.toFixed(1)}" x2="${ix.toFixed(1)}" y2="${(iy + len).toFixed(1)}"/><circle class="bulb" cx="${ix.toFixed(1)}" cy="${(iy + len).toFixed(1)}" r="1.6" style="--c:${BULB.white};--d:${(i % 7) * 0.17}s"/>`;
      }
      return s;
    }
    case 'star':
      return `<path class="bulb-shape" style="--c:#ffcf5a" d="${starPath(px, py, 11)}"/>`;
    case 'roofSanta':
      return `<g transform="translate(${px} ${py + 4})">
        <path class="sack" d="M7 4q10-2 9 9h-11z"/><ellipse class="inflate-red" cx="0" cy="4" rx="8" ry="9"/>
        <rect class="inflate-belt" x="-8" y="3" width="16" height="2.6"/><circle class="inflate-face" cx="0" cy="-9" r="5.4"/>
        <path class="inflate-beard" d="M-5.4 -9q5.4 10 10.8 0q-2 4-5.4 4t-5.4-4z"/><path class="inflate-red" d="M-5.5 -12q1-8 9-6l3 5z"/>
        <circle class="inflate-white" cx="6.5" cy="-13" r="1.8"/><path class="glow-line" style="--c:${BULB.red}" d="M-8 -2q8 4 16 0"/></g>`;
    case 'candles':
      return S.windows.map(([wx, wy, w, wh]) => {
        const cx = wx + w / 2;
        return `<rect class="candle" x="${cx - 1.6}" y="${wy + wh - 8}" width="3.2" height="8" rx="1"/><ellipse class="bulb" cx="${cx}" cy="${wy + wh - 10.5}" rx="1.7" ry="2.6" style="--c:${BULB.warm};--d:${(wx % 5) * 0.2}s"/>`;
      }).join('');
    case 'wreaths':
      return [58, 88, 132, 162].map((wx, i) => `<g transform="translate(${wx} 151)"><circle class="wreath" r="5.5"/>
        ${[0, 1, 2, 3, 4, 5].map((k) => `<circle class="bulb" cx="${(Math.cos(k * 1.047) * 5.5).toFixed(1)}" cy="${(Math.sin(k * 1.047) * 5.5).toFixed(1)}" r="1.1" style="--c:${BULB[k % 2 ? 'red' : 'gold']};--d:${(i + k) * 0.13}s"/>`).join('')}
        <path class="bow" d="M0 5l-3 4M0 5l3 4"/></g>`).join('');
    case 'santa':
      return `<g transform="translate(${x} 0)">
        <ellipse class="inflate-red" cx="0" cy="138" rx="15" ry="19"/><rect class="inflate-belt" x="-15" y="134" width="30" height="5"/>
        <circle class="inflate-face" cx="0" cy="113" r="9"/><path class="inflate-beard" d="M-9 113q9 16 18 0q-3 6-9 6t-9-6z"/>
        <path class="inflate-red" d="M-9 108q2-14 16-10l4 9z"/><circle class="inflate-white" cx="11" cy="107" r="3"/></g>`;
    case 'reindeer':
      return `<g transform="translate(${x} 0)" style="--c:${BULB.warm}">
        <path class="glow-line" d="M-14 128q14-6 26 0v10h-26z"/><path class="glow-line" d="M-12 138v18M-6 138v18M6 138v18M10 138v18"/>
        <path class="glow-line" d="M12 128l5-12"/><circle class="glow-line" cx="18" cy="113" r="4"/><path class="glow-line" d="M16 109l-4-9M20 109l4-9M13 103l-4 1M23 103l4 1"/></g>`;
    case 'roos':
      return `<g transform="translate(${x} 0)" style="--c:${BULB.white}">
        <path class="glow-line" d="M-10 156q-2-10 4-18q-6-10 2-18q6-4 10 2l4-6l1 5l3 1l-6 4q2 8-3 14q4 8 10 14h-8"/>
        <path class="glow-line" d="M-6 138q-12 8-14 18"/><path class="glow-line" d="M2 128l-6 6"/>
        <path class="glow-line" d="M10 156q-1-6 3-10q-3-5 1-9q3-2 5 1l2-3l1 3l-3 2q1 4-2 7q2 5 6 9"/></g>`;
    case 'flamingo':
      return `<g transform="translate(${x} 0)">
        <path class="legs" d="M-2 156v-16M3 156v-16"/><ellipse class="inflate-pink" cx="0" cy="134" rx="13" ry="9"/>
        <path class="neck" d="M8 130q10-8 2-18q-6-8 2-12"/><circle class="inflate-pink" cx="13" cy="100" r="4.5"/>
        <path class="beak" d="M17 100l6 2-5 2z"/><path class="inflate-red" d="M9 97q3-9 11-5l1 4z"/><circle class="inflate-white" cx="21" cy="96" r="1.8"/></g>`;
    case 'canes':
      return `<g transform="translate(${x} 0)"><path class="cane-w" d="M-9 158v-24a5 5 0 0 1 10 0"/><path class="cane-r" d="M-9 158v-24a5 5 0 0 1 10 0"/>
        <path class="cane-w" d="M5 158v-18a5 5 0 0 1 10 0"/><path class="cane-r" d="M5 158v-18a5 5 0 0 1 10 0"/>
        <circle class="bulb" cx="-4" cy="131" r="1.6" style="--c:${BULB.red}"/><circle class="bulb" cx="10" cy="137" r="1.6" style="--c:${BULB.red};--d:.4s"/></g>`;
    case 'tree': {
      let s = `<g transform="translate(${x} 0)"><rect class="tree-trunk" x="-3" y="150" width="6" height="8"/><path class="tree-body" d="M0 104l18 46h-36z"/>`;
      const spots = [[0, 112], [-5, 122], [6, 126], [-9, 134], [3, 136], [11, 141], [-12, 145], [-2, 146]];
      spots.forEach(([bx, by], i) => { s += `<circle class="bulb" cx="${bx}" cy="${by}" r="2" style="--c:${BULB[SCHEME.multi[i % 5]]};--d:${i * 0.19}s"/>`; });
      return `${s}<path class="bulb-shape" style="--c:#ffcf5a" d="${starPath(0, 101, 5)}"/></g>`;
    }
    default: return '';
  }
}

/** A small picture of a decoration for the picker. */
function swatchFor(o) {
  if (o.item === 'string') return bulbsAlong([[3, 10], [37, 10]], o.colour, 8, 3);
  if (o.item === 'chase') return bulbsAlong([[3, 10], [37, 10]], 'multi', 6, 2.4);
  const key = { white: 'white', gold: 'gold', red: 'red', warm: 'warm', green: 'green', pink: 'pink', multi: 'amber' }[ITEMS[o.item].colour];
  return `<circle class="bulb" cx="20" cy="10" r="6" style="--c:${BULB[key]}"/>`;
}

/** The clickable area of each slot (drawn dashed while it's empty), and where its "+" goes. */
function slotShape(slot, S) {
  const [px, py] = S.peak;
  switch (slot) {
    case 'roof': return `<path d="${S.roofHit || S.roof}"/>`;
    case 'peak': return `<circle cx="${px}" cy="${py}" r="12"/>`;
    case 'windows': return `<g>${S.windows.map(([x, y, w, hgt]) => `<rect x="${x - 5}" y="${y - 5}" width="${w + 10}" height="${hgt + 10}" rx="3"/>`).join('')}</g>`;
    case 'fence': return '<rect x="4" y="143" width="212" height="18" rx="3"/>';
    case 'yardL': return '<rect x="11" y="96" width="44" height="62" rx="6"/>';
    default: return '<rect x="165" y="96" width="44" height="62" rx="6"/>';
  }
}
function plusAt(slot, S) {
  if (slot === 'roof') return S.plusRoof;
  if (slot === 'peak') return S.peak;
  if (slot === 'windows') return [110, S.windows.reduce((n, [, y, , hgt]) => n + y + hgt / 2, 0) / S.windows.length];
  if (slot === 'fence') return [110, 152];
  return [slot === 'yardL' ? 33 : 187, 127];
}

function houseSvg(styleId, i) {
  const S = STYLES[styleId];
  let pickets = '';
  for (let x = 8; x <= 212; x += 9) pickets += `<path d="M${x} 166v-17l2.5-3 2.5 3v17z"/>`;
  const [dx, dy, dw, dh] = S.door;
  return `<svg class="house-svg" viewBox="0 -14 220 190" role="group" aria-label="House">
    <rect class="lawn" x="0" y="158" width="220" height="18"/>
    ${S.behind ? S.behind() : ''}
    <path class="wall" d="${S.wall}" style="fill:${S.walls[i % S.walls.length]}"/>
    ${S.extra ? S.extra() : ''}
    <path class="roof" d="${S.roof}" style="fill:${S.roofs[i % S.roofs.length]}"/>
    ${S.roofExtra ? S.roofExtra() : ''}
    ${S.windows.map(([x, y, w, hgt]) => `<rect class="window" x="${x}" y="${y}" width="${w}" height="${hgt}" rx="1.5"/><path class="window-bar" d="M${x + w / 2} ${y}v${hgt}M${x} ${y + hgt / 2}h${w}"/>`).join('')}
    <rect class="door" x="${dx}" y="${dy}" width="${dw}" height="${dh}" rx="2"/><circle class="knob" cx="${dx + dw - 4}" cy="${dy + dh / 2 + 2}" r="1.3"/>
    <g class="fence">${pickets}<rect x="6" y="152" width="208" height="3"/></g>
    ${SLOT_IDS.map((slot) => `<g class="slot" data-slot="${slot}" tabindex="0" role="button">
      <g class="slot-hit">${slotShape(slot, S)}</g><g class="slot-decor"></g>
      <g class="slot-plus" transform="translate(${plusAt(slot, S).map((v) => v.toFixed(1)).join(' ')})"><circle r="6.5"/><path d="M-3 0h6M0-3v6"/></g></g>`).join('')}
  </svg>`;
}

// ---------- State ----------
let level = 0;
let decor = []; // per house: { slot: { item, colour } | null }
let night = false;
const bestStars = readBest('street-stars', {});
const bestCache = new Map();
const bestFor = (i) => { if (!bestCache.has(i)) bestCache.set(i, bestPossible(STREETS[i])); return bestCache.get(i); };

const street = () => STREETS[level];
const spent = () => decor.reduce((n, d) => n + costOf(d), 0);
const budgetLeft = () => street().budget - spent();
// Open once the street before has a star, and always once you've played it yourself.
const unlocked = (i) => i === 0 || i in bestStars || (bestStars[i - 1] || 0) > 0;

function renderLevels() {
  $('levels').replaceChildren(...STREETS.map((s, i) => {
    const stars = bestStars[i] || 0;
    const b = h('button', {
      type: 'button', class: `level-btn${i === level ? ' is-current' : ''}`, 'aria-pressed': String(i === level), disabled: unlocked(i) ? null : '',
      'aria-label': `${s.name}${unlocked(i) ? `, ${stars} of 3 stars` : ', locked'}`,
    }, h('span', { class: 'level-num' }, s.name), h('span', { class: 'level-stars', 'aria-hidden': 'true' }, unlocked(i) ? '★★★'.slice(0, stars) + '☆☆☆'.slice(stars) : 'Locked'));
    b.addEventListener('click', () => loadLevel(i));
    return b;
  }));
  // When the levels are a row you swipe along, keep the current one in view
  const nav = $('levels'); const cur = nav.querySelector('.is-current');
  if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
}

function loadLevel(i) {
  level = i;
  decor = street().houses.map(() => Object.fromEntries(SLOT_IDS.map((s) => [s, null])));
  setNight(false);
  $('results').hidden = true;
  $('streetName').textContent = street().name;
  $('houses').replaceChildren(...street().houses.map(([owner, request], hi) => {
    const el = h('article', { class: 'house', dataset: { house: String(hi) } },
      h('div', { class: 'house-tag' }, h('strong', null, owner), h('span', null, `“${REQUESTS[request].text(street().fuse)}”`)),
      h('div', { class: 'house-card', hidden: '' }),
      h('div', { class: 'house-art' }),
      h('div', { class: 'house-meta' },
        h('span', { class: 'fuse' }, h('span', { class: 'fuse-label' }, 'Power'), h('span', { class: 'fuse-bar' }, h('span', { class: 'fuse-fill' })), h('span', { class: 'fuse-num' })),
        h('span', { class: 'house-cost' })));
    el.dataset.style = STYLE_IDS[(hi + level * 2) % STYLE_IDS.length];
    el.querySelector('.house-art').innerHTML = houseSvg(el.dataset.style, hi + level);
    for (const g of el.querySelectorAll('.slot')) {
      const open = () => openPicker(hi, g.dataset.slot);
      g.addEventListener('click', open);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    }
    return el;
  }));
  renderLevels();
  refresh();
  $('scene').scrollLeft = 0;
}

/** Bring every house, the budget and the fuses up to date. */
function refresh() {
  const { fuse } = street();
  document.querySelectorAll('.house').forEach((el, hi) => {
    const d = decor[hi];
    for (const g of el.querySelectorAll('.slot')) {
      const slot = g.dataset.slot;
      const it = d[slot];
      g.classList.toggle('is-filled', Boolean(it));
      g.querySelector('.slot-decor').innerHTML = drawDecor(slot, it, STYLES[el.dataset.style]);
      const what = it ? `${ITEMS[it.item].name}${it.colour ? `, ${COLOURS[it.colour].toLowerCase()}` : ''}` : 'empty';
      g.setAttribute('aria-label', `${SLOTS[slot].name}: ${what}. Change it.`);
    }
    const power = powerOf(d);
    el.querySelector('.fuse-fill').style.width = `${Math.min(100, (power / fuse) * 100)}%`;
    el.querySelector('.fuse').classList.toggle('is-over', power > fuse);
    el.querySelector('.fuse').classList.toggle('is-near', power <= fuse && power >= fuse - 1);
    el.querySelector('.fuse-num').textContent = `${power} of ${fuse}`;
    el.querySelector('.house-cost').textContent = `$${costOf(d)} spent`;
  });
  $('budget').textContent = `$${budgetLeft()} of $${street().budget}`;
}

// ---------- The picker ----------
let picking = null; // { house, slot, opener }
function openPicker(house, slot) {
  if (night) return;
  picking = { house, slot, opener: document.activeElement };
  const [owner, request] = street().houses[house];
  $('pickerTitle').textContent = `${SLOTS[slot].name}: ${owner}`;
  $('pickerRequest').textContent = `They asked: “${REQUESTS[request].text(street().fuse)}”`;
  renderOptions();
  $('picker').hidden = false;
  $('pickerBackdrop').hidden = false;
  $('picker').querySelector('.pick-opt:not(:disabled)')?.focus();
}
function closePicker() {
  if (!picking) return;
  $('picker').hidden = true;
  $('pickerBackdrop').hidden = true;
  picking.opener?.focus?.();
  picking = null;
}
$('pickerClose').addEventListener('click', closePicker);
$('pickerBackdrop').addEventListener('click', closePicker);
addEventListener('keydown', (e) => { if (e.key === 'Escape') closePicker(); });

function renderOptions() {
  const { house, slot } = picking;
  const [, request] = street().houses[house];
  const current = decor[house][slot];
  const free = budgetLeft() + (current ? ITEMS[current.item].cost : 0);
  const fuse = street().fuse;
  const powerWithout = powerOf({ ...decor[house], [slot]: null });
  const options = [null, ...SLOTS[slot].items.flatMap((item) => (item === 'string' ? Object.keys(COLOURS).map((colour) => ({ item, colour })) : [{ item }]))];
  $('pickerOptions').replaceChildren(...options.map((o) => {
    const same = o === null ? !current : current && current.item === o.item && current.colour === o.colour;
    if (o === null) {
      const b = h('button', { type: 'button', class: `pick-opt pick-none${same ? ' is-current' : ''}` }, h('span', { class: 'pick-name' }, 'Leave it bare'));
      b.addEventListener('click', () => choose(null));
      return b;
    }
    const it = ITEMS[o.item];
    const afford = it.cost <= free;
    const overFuse = powerWithout + it.power > fuse;
    const fits = REQUESTS[request].allows ? REQUESTS[request].allows(o) : null;
    const swatch = h('span', { class: 'pick-swatch', 'aria-hidden': 'true' });
    swatch.innerHTML = `<svg viewBox="0 0 40 20">${swatchFor(o)}</svg>`;
    const b = h('button', { type: 'button', class: `pick-opt${same ? ' is-current' : ''}`, disabled: afford ? null : '' },
      swatch,
      h('span', { class: 'pick-name' }, it.name, o.colour ? h('small', null, COLOURS[o.colour]) : null),
      h('span', { class: 'pick-facts' }, h('span', null, `$${it.cost}`), h('span', { class: overFuse ? 'is-warn' : '' }, `${it.power} power`)),
      h('span', { class: 'pick-notes' },
        fits === null ? null : h('span', { class: `pick-fit ${fits ? 'is-yes' : 'is-no'}` }, fits ? 'Ticks their box' : 'Not what they asked for'),
        !afford ? h('span', { class: 'pick-fit is-no' }, 'Can’t afford it') : overFuse ? h('span', { class: 'pick-fit is-no' }, 'That’ll blow the fuse') : null));
    b.addEventListener('click', () => choose(o));
    return b;
  }));
}

function choose(o) {
  const { house, slot } = picking;
  decor[house][slot] = o ? { ...o } : null;
  refresh();
  closePicker();
}

// ---------- Switching on, and the judges ----------
function setNight(on) {
  night = on;
  $('scene').classList.toggle('is-night', on);
  $('goBtn').textContent = on ? 'Change the decorations' : 'Switch on the lights';
  for (const g of document.querySelectorAll('.slot')) g.setAttribute('tabindex', on ? '-1' : '0');
  if (!on) {
    for (const c of document.querySelectorAll('.house-card')) c.hidden = true;
    $('ute').style.transform = '';
    $('ute').classList.remove('is-driving');
  }
}

let judging = null;
$('goBtn').addEventListener('click', () => {
  if (night) { if (judging) judging.live = false; setNight(false); $('results').hidden = true; return; }
  switchOn();
});

async function switchOn() {
  setNight(true);
  const token = { live: true };
  judging = token;
  const { fuse } = street();
  const results = street().houses.map(([, request], i) => scoreHouse(decor[i], request, fuse));
  document.querySelectorAll('.house').forEach((el, i) => el.classList.toggle('is-blown', results[i].blown));
  // The judges' ute drives the length of the street; each house gets its card as the ute reaches it.
  const scene = $('scene');
  const ute = $('ute');
  const houses = [...document.querySelectorAll('.house')];
  const width = scene.scrollWidth;
  const duration = REDUCED ? 600 : Math.max(3500, houses.length * 1500);
  ute.classList.add('is-driving');
  const shown = new Set();
  await new Promise((resolve) => {
    const start = performance.now();
    (function step(now) {
      if (!token.live) { resolve(); return; }
      const f = Math.min(1, (now - start) / duration);
      const x = -130 + (width + 130) * f;
      ute.style.transform = `translateX(${x}px)`;
      if (scene.scrollWidth > scene.clientWidth) scene.scrollLeft = Math.max(0, x - scene.clientWidth / 2);
      houses.forEach((el, i) => {
        if (shown.has(i) || x + 60 < el.offsetLeft + el.offsetWidth / 2) return;
        shown.add(i);
        const r = results[i];
        const card = el.querySelector('.house-card');
        card.replaceChildren(h('strong', null, String(r.score)), h('span', null, r.comment));
        card.className = `house-card${r.blown ? ' is-blown' : r.score >= 80 ? ' is-great' : ''}`;
        card.hidden = false;
      });
      if (f < 1) requestAnimationFrame(step); else resolve();
    }(performance.now()));
  });
  if (!token.live) return;
  showResults(results);
}

function showResults(results) {
  const score = streetScore(results.map((r) => r.score));
  const best = bestFor(level);
  const stars = starsFor(score, best);
  const before = bestStars[level] || 0;
  const bestScores = readBest('street-scores', {});
  if (score > (bestScores[level] || 0)) { bestScores[level] = score; saveBest('street-scores', bestScores); }
  // Saved even with no stars, so a street you've played stays open to replay.
  if (stars > before || !(level in bestStars)) { bestStars[level] = Math.max(stars, before); saveBest('street-stars', bestStars); }
  renderLevels();
  const next = level + 1 < STREETS.length && unlocked(level + 1);
  const again = h('button', { type: 'button', class: 'btn' }, 'Change the decorations');
  again.addEventListener('click', () => { setNight(false); $('results').hidden = true; });
  const nextBtn = next ? h('button', { type: 'button', class: 'btn btn-primary' }, `Next: ${STREETS[level + 1].name}`) : null;
  nextBtn?.addEventListener('click', () => loadLevel(level + 1));
  const nudge = h('div', { class: 'lb-finish' });
  $('results').replaceChildren(
    h('div', { class: 'results-stars', 'aria-label': `${stars} of 3 stars` }, ...[0, 1, 2].map((i) => h('span', { class: i < stars ? 'is-on' : '', 'aria-hidden': 'true' }, '★'))),
    h('h2', null, `${street().name}: ${score} out of 100`),
    h('p', null, stars === 3 ? 'The judges reckon that’s as good as this street gets. Ripper!'
      : `The elves reckon they could get ${best} on this budget. ${stars ? 'Reckon you can get closer?' : 'Get a star to unlock the next street.'}`),
    h('ul', { class: 'results-list' }, ...street().houses.map(([owner], i) => h('li', null, h('strong', null, `${owner}: ${results[i].score}`), ` ${results[i].comment}`))),
    h('div', { class: 'results-actions' }, again, nextBtn,
      level + 1 >= STREETS.length && stars ? h('span', { class: 'results-done' }, 'That’s every street done. Merry Christmas, legend!') : null),
    nudge);
  mountFinishNudge(nudge);
  $('results').hidden = false;
  $('results').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest' });
}

// Start on the first street not yet given three stars.
const firstOpen = STREETS.findIndex((_, i) => unlocked(i) && (bestStars[i] || 0) < 3);
loadLevel(firstOpen === -1 ? 0 : firstOpen);
