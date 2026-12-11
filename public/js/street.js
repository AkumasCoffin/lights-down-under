// Light Up the Street: share the street's tray of decorations out between the houses, keep within each
// house's fuse, then switch on for the judges. Each house is drawn isometric, on its own block: you see
// the roof, the front and one side, the front yard, the path and the driveway.
import { h } from './dom.js';
import { setUpPage, readBest, saveBest, REDUCED, phoneMenu } from './games-common.js';
import { mountFinishNudge } from './player.js';
import {
  SPOTS, SPOT_IDS, STYLES, ITEMS, REQUESTS, STREETS, powerOf, scoreHouse, streetScore, bestPossible, starsFor,
  emptyHouse, trayLeft, keyOf, fromKey, nameOf,
} from './street-rules.js';

setUpPage();
const $ = (id) => document.getElementById(id);

// ---------- Drawing: the isometric bits ----------
const BULB = { red: '#ff4d57', amber: '#ffb547', green: '#3fd46a', blue: '#5fb8ff', pink: '#ff7bd5', warm: '#ffd89a', white: '#eef6ff', gold: '#ffcf5a', ice: '#9fdcff' };
const SCHEME = {
  multi: ['red', 'amber', 'green', 'blue', 'pink'], warm: ['warm'], blue: ['ice', 'white'], redgreen: ['red', 'green'], white: ['white'],
  gold: ['gold', 'warm'], red: ['red'],
};
const f1 = (n) => n.toFixed(1);
/** World to screen: x runs down to the right, y down to the left, z straight up. */
const P = (x, y, z = 0) => [x - y, (x + y) / 2 - z];
const pts = (list) => list.map((p) => P(...p).map(f1).join(',')).join(' ');
const poly = (list, fill, cls = '') => `<polygon${cls ? ` class="${cls}"` : ''} points="${pts(list)}"${fill ? ` style="fill:${fill}"` : ''}/>`;
const line = (list, cls) => `<polyline class="${cls}" points="${pts(list)}"/>`;
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/** A point on a four-cornered face [near-left, near-right, far-right, far-left]: u across, v towards the far edge. */
const onQuad = ([a, b, c, d], u, v) => lerp(lerp(a, b, u), lerp(d, c, u), v);
const onScreen = (list) => list.map((p) => P(...p));

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
/** A box from (x0, y0, z0) to (x1, y1, z1): the three faces you can see, shaded. */
function box(x0, y0, z0, x1, y1, z1, colour) {
  return poly([[x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1]], shade(colour, 0.78))
    + poly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], colour)
    + poly([[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]], shade(colour, 1.14));
}

const bulb = (x, y, r, c, d = 0, chase = false) => `<circle class="bulb${chase ? ' bulb--chase' : ''}" cx="${f1(x)}" cy="${f1(y)}" r="${r}" style="--c:${c};--d:${f1(d)}s"/>`;
/** Bulbs spaced along a line through screen points. `chase` makes them light up one after another. */
function bulbsAlong(points, scheme, spacing = 5.5, r = 1.4, chase = false) {
  const colours = SCHEME[scheme];
  let out = `<polyline class="wire" points="${points.map((p) => p.map(f1).join(',')).join(' ')}"/>`;
  let n = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / spacing));
    for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
      const f = s / steps;
      const delay = chase ? n * 0.07 : (n % 7) * 0.17;
      out += bulb(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, r, BULB[colours[n % colours.length]], delay, chase);
      n++;
    }
  }
  return out;
}
const starPath = (cx, cy, r) => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    d += `${i ? 'L' : 'M'}${f1(cx + Math.cos(a) * rr)} ${f1(cy + Math.sin(a) * rr)}`;
  }
  return `${d}Z`;
};
/** Something standing up (a blow-up, a tree...): drawn flat, facing you, feet at (x, y, z). Its art has its feet at y=158. */
const stand = (x, y, z, k, art) => { const [sx, sy] = P(x, y, z); return `<g transform="translate(${f1(sx)} ${f1(sy)}) scale(${k}) translate(0 -158)">${art}</g>`; };

// ---------- The standing-up decorations (feet at y=158, centred on x=0) ----------
const ART = {
  santa: () => `<ellipse class="inflate-red" cx="0" cy="138" rx="15" ry="19"/><rect class="inflate-belt" x="-15" y="134" width="30" height="5"/>
    <circle class="inflate-face" cx="0" cy="113" r="9"/><path class="inflate-beard" d="M-9 113q9 16 18 0q-3 6-9 6t-9-6z"/>
    <path class="inflate-red" d="M-9 108q2-14 16-10l4 9z"/><circle class="inflate-white" cx="11" cy="107" r="3"/>`,
  roofSanta: () => `<g transform="translate(0 145)"><path class="sack" d="M7 4q10-2 9 9h-11z"/><ellipse class="inflate-red" cx="0" cy="4" rx="8" ry="9"/>
    <rect class="inflate-belt" x="-8" y="3" width="16" height="2.6"/><circle class="inflate-face" cx="0" cy="-9" r="5.4"/>
    <path class="inflate-beard" d="M-5.4 -9q5.4 10 10.8 0q-2 4-5.4 4t-5.4-4z"/><path class="inflate-red" d="M-5.5 -12q1-8 9-6l3 5z"/>
    <circle class="inflate-white" cx="6.5" cy="-13" r="1.8"/><path class="glow-line" style="--c:${BULB.red}" d="M-8 -2q8 4 16 0"/></g>`,
  reindeer: () => `<g style="--c:${BULB.warm}"><path class="glow-line" d="M-14 128q14-6 26 0v10h-26z"/><path class="glow-line" d="M-12 138v18M-6 138v18M6 138v18M10 138v18"/>
    <path class="glow-line" d="M12 128l5-12"/><circle class="glow-line" cx="18" cy="113" r="4"/><path class="glow-line" d="M16 109l-4-9M20 109l4-9M13 103l-4 1M23 103l4 1"/></g>`,
  roos: () => `<g style="--c:${BULB.white}"><path class="glow-line" d="M-10 156q-2-10 4-18q-6-10 2-18q6-4 10 2l4-6l1 5l3 1l-6 4q2 8-3 14q4 8 10 14h-8"/>
    <path class="glow-line" d="M-6 138q-12 8-14 18"/><path class="glow-line" d="M2 128l-6 6"/>
    <path class="glow-line" d="M10 156q-1-6 3-10q-3-5 1-9q3-2 5 1l2-3l1 3l-3 2q1 4-2 7q2 5 6 9"/></g>`,
  flamingo: () => `<path class="legs" d="M-2 156v-16M3 156v-16"/><ellipse class="inflate-pink" cx="0" cy="134" rx="13" ry="9"/>
    <path class="neck" d="M8 130q10-8 2-18q-6-8 2-12"/><circle class="inflate-pink" cx="13" cy="100" r="4.5"/>
    <path class="beak" d="M17 100l6 2-5 2z"/><path class="inflate-red" d="M9 97q3-9 11-5l1 4z"/><circle class="inflate-white" cx="21" cy="96" r="1.8"/>`,
  tree: () => {
    let s = '<rect class="tree-trunk" x="-3" y="150" width="6" height="8"/><path class="tree-body" d="M0 104l18 46h-36z"/>';
    [[0, 112], [-5, 122], [6, 126], [-9, 134], [3, 136], [11, 141], [-12, 145], [-2, 146]].forEach(([bx, by], i) => { s += bulb(bx, by, 2, BULB[SCHEME.multi[i % 5]], i * 0.19); });
    return `${s}<path class="bulb-shape" style="--c:#ffcf5a" d="${starPath(0, 101, 5)}"/>`;
  },
  snowman: () => `<circle class="blow-white" cx="0" cy="141" r="16"/><circle class="blow-white" cx="0" cy="117" r="11"/><circle class="blow-white" cx="0" cy="99" r="8"/>
    <path class="scarf" d="M-8 107q8 4 16 0l1 4q-9 5-18 0z"/><path class="scarf" d="M5 109l3 10h-5z"/>
    <rect class="hat" x="-6" y="82" width="12" height="11" rx="1"/><rect class="hat" x="-10" y="92" width="20" height="3" rx="1"/>
    <path class="carrot" d="M0 99l10 2-10 2z"/><circle class="coal" cx="-3" cy="97" r="1.3"/><circle class="coal" cx="3" cy="96.5" r="1.3"/>
    <circle class="coal" cx="0" cy="114" r="1.4"/><circle class="coal" cx="0" cy="121" r="1.4"/><circle class="coal" cx="0" cy="135" r="1.6"/>`,
  nativity: () => `<path class="stable" d="M-22 158V114h44v44z"/><path class="stable-roof" d="M-27 116L0 98l27 18z"/>
    <path class="straw" d="M-22 158l3-6h38l3 6z"/>${bulb(0, 144, 4, BULB.warm)}
    <path class="manger" d="M-7 147h14l-3 6h-8z"/><ellipse class="baby" cx="0" cy="146" rx="4.5" ry="2.6"/>
    <path class="robe-blue" d="M-18 158q0-16 4-21q5 3 6 21z"/><circle class="face" cx="-13" cy="134" r="3"/>
    <path class="robe-brown" d="M9 158q0-19 5-23q5 3 5 23z"/><circle class="face" cx="14" cy="132" r="3"/>
    <path class="bulb-shape" style="--c:#ffcf5a" d="${starPath(0, 90, 6)}"/>`,
  croc: () => `<path class="blow-green" d="M-42 154q14-4 22-10q10-6 30-4q14 1 20 6l18 2q4 2 0 5l-20 1q-10 4-40 4q-18 0-30-4z"/>
    <path class="blow-green" d="M-12 154l-4 4h8zM10 155l-3 3h8z"/><path class="croc-ridge" d="M-20 145l3-3 3 3 3-3 3 3 3-3 3 3"/>
    <circle class="blow-green" cx="16" cy="141" r="4"/><circle class="coal" cx="17" cy="140" r="1.3"/>
    <path class="teeth" d="M30 151l2 2 2-2 2 2 2-2 2 2"/>
    <path class="inflate-red" d="M10 139q2-12 14-9l3 6z"/><rect class="inflate-white" x="9" y="137" width="15" height="3" rx="1.5"/><circle class="inflate-white" cx="27" cy="130" r="2.4"/>`,
  hoist: () => {
    const ends = [[-36, 128], [-15, 134], [15, 134], [36, 128]];
    return `<path class="hoist-pole" d="M0 158V84M-6 158h12"/>${ends.map((e) => bulbsAlong([[0, 86], e], 'multi', 5, 1.9)).join('')}
      ${bulbsAlong(ends, 'multi', 6, 1.9)}<path class="bulb-shape" style="--c:#ffcf5a" d="${starPath(0, 81, 6)}"/>`;
  },
  palm: (lit) => {
    const trunk = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10; trunk.push([2 * (1 - t) * t * -4 + t * t * 6, (1 - t) ** 2 * 158 + 2 * (1 - t) * t * 128 + t * t * 102]); }
    const tips = [[-20, 100], [-12, 86], [26, 88], [30, 106], [12, 118]];
    return `<path class="palm-trunk" d="M0 158Q-4 128 6 102"/>${tips.map(([x, y]) => `<path class="frond" d="M6 102Q${f1((6 + x) / 2)} ${f1(Math.min(102, y) - 10)} ${x} ${y}"/>`).join('')}
      <circle class="coconut" cx="4" cy="105" r="2.2"/><circle class="coconut" cx="8.5" cy="105.5" r="2.2"/>
      ${lit ? bulbsAlong(trunk, 'warm', 5, 1.8) + tips.map(([x, y], i) => bulb(x, y, 2, BULB.gold, i * 0.2)).join('') : ''}`;
  },
  sleigh: () => `<g style="--c:${BULB.warm}"><path class="glow-line" d="M20 138q8-4 16 0v6h-16zM22 144v8M33 144v8M36 138l3-8M39 130l-3-6M39 130l4-6"/>
    <path class="glow-line" d="M44 132q8-4 16 0v6h-16zM46 138v8M57 138v8M60 132l3-8M63 124l-3-6M63 124l4-6"/></g>
    <path class="rein" d="M8 136q20-6 40-2"/>
    <path class="inflate-red" d="M-12 140q0-11 6-11t6 11z"/><circle class="inflate-face" cx="-6" cy="127" r="4"/><path class="inflate-beard" d="M-10 127q4 7 8 0z"/>
    <path class="inflate-red" d="M-10 125q1-7 7-5l3 4z"/>
    <path class="sleigh-body" d="M-22 150q-4-16 4-16l4 8h16q6 0 10-10h4l-2 14q-2 4-8 4z"/>
    <path class="runner" d="M-26 156h40q6 0 8-6M-14 150v6M6 150v6"/><path class="glow-line" style="--c:${BULB.red}" d="M-20 146h28"/>`,
  candle: () => `<rect class="candle" x="-2" y="146" width="4" height="12" rx="1"/>${bulb(0, 142, 2.6, BULB.warm)}`,
  cane: () => '<path class="cane-w" d="M-3 158v-24a5 5 0 0 1 10 0"/><path class="cane-r" d="M-3 158v-24a5 5 0 0 1 10 0"/>',
  santaBarbie: () => `<ellipse class="inflate-red" cx="0" cy="140" rx="13" ry="18"/><rect class="inflate-belt" x="-13" y="137" width="26" height="4"/>
    <circle class="inflate-face" cx="0" cy="116" r="8"/><path class="inflate-beard" d="M-8 116q8 14 16 0q-3 5-8 5t-8-5z"/>
    <path class="inflate-red" d="M-8 111q2-12 14-9l3 8z"/><circle class="inflate-white" cx="10" cy="105" r="2.6"/>
    <rect class="apron" x="-8" y="128" width="16" height="22" rx="2"/><path class="tongs" d="M10 132l14 6M10 134l14 5"/>`,
};

// ---------- The houses ----------
const LW = 104; // the block: x across, y from the back to the street
const LD = 112;
const FY = LD - 5; // the front fence
const OX = 10;
const OY = 12;
const HOUSE = {
  cottage: {
    W: 60, D: 40, H: 24, roof: 'gable', R: 22, chimney: true, tex: 'boards',
    walls: ['#e9d8b8', '#c9d6e3', '#e6c3b3'], roofs: ['#7a3b2e', '#4b5563', '#3f5a4a'],
    windows: [[7, 7, 12, 10], [41, 7, 12, 10]], door: [25, 0, 10, 17],
  },
  brick: {
    W: 64, D: 42, H: 21, roof: 'hip', R: 17, inset: 18, chimney: true, tex: 'mortar',
    walls: ['#a5523a', '#b9664a', '#8f4a36'], roofs: ['#5a5f6b', '#7a3b2e', '#43484f'],
    windows: [[8, 6, 14, 9], [42, 6, 14, 9]], door: [27, 0, 10, 16],
  },
  queenslander: {
    W: 60, D: 40, H: 22, base: 12, roof: 'hip', R: 22, inset: 24, stilts: true, tex: 'boards', iron: true,
    walls: ['#f4efe4', '#e8f0ea', '#f6ead8'], roofs: ['#8d98a5', '#6f8f7a', '#a0563e'],
    windows: [[7, 6, 11, 12], [42, 6, 11, 12]], door: [25, 0, 10, 17],
  },
  shack: {
    W: 54, D: 38, H: 21, roof: 'skillion', R: 9, tex: 'boards', iron: true, palm: true,
    walls: ['#bfe3d6', '#cfe0f0', '#f3d9a4'], roofs: ['#8d98a5', '#9aa5b1', '#7d8793'],
    windows: [[7, 7, 14, 8], [34, 7, 13, 8]], door: [22, 0, 9, 16],
  },
  twostorey: {
    W: 56, D: 40, H: 42, roof: 'hip', R: 15, inset: 14, band: 21,
    walls: ['#efe6d2', '#e2e6ea', '#ead7c6'], roofs: ['#3d434d', '#6b4a3a', '#4b5563'],
    windows: [[7, 6, 11, 10], [38, 6, 11, 10], [7, 27, 11, 10], [38, 27, 11, 10]], door: [23, 0, 10, 17],
  },
};

/** Where everything on one block is: the house's faces and edges, and the spots in the yard. */
function geometry(style) {
  const S = HOUSE[style];
  const x0 = OX; const x1 = OX + S.W; const y0 = OY; const y1 = OY + S.D; const ym = (y0 + y1) / 2;
  const b = S.base || 0; const T = b + S.H; const R = S.R; const ov = 3; const i = S.inset || 0;
  let front; let roofline; let eaves; let peak; let side = null;
  if (S.roof === 'gable') {
    front = [[x0 - ov, y1 + ov, T], [x1 + ov, y1 + ov, T], [x1 + ov, ym, T + R], [x0 - ov, ym, T + R]];
    roofline = [[x0 - ov, y1 + ov, T], [x0 - ov, ym, T + R], [x1 + ov, ym, T + R], [x1 + ov, y1 + ov, T]];
    eaves = [[x0 - ov, y1 + ov, T], [x1 + ov, y1 + ov, T]];
    peak = [(x0 + x1) / 2, ym, T + R];
  } else if (S.roof === 'hip') {
    front = [[x0 - ov, y1 + ov, T], [x1 + ov, y1 + ov, T], [x1 - i, ym, T + R], [x0 + i, ym, T + R]];
    side = [[x1 + ov, y1 + ov, T], [x1 + ov, y0 - ov, T], [x1 - i, ym, T + R]];
    roofline = [[x0 - ov, y1 + ov, T], [x0 + i, ym, T + R], [x1 - i, ym, T + R], [x1 + ov, y1 + ov, T]];
    eaves = [[x0 - ov, y1 + ov, T], [x1 + ov, y1 + ov, T], [x1 + ov, y0 - ov, T]];
    peak = [(x0 + x1) / 2, ym, T + R];
  } else {
    front = [[x0 - ov, y1 + ov, T], [x1 + ov, y1 + ov, T], [x1 + ov, y0 - ov, T + R], [x0 - ov, y0 - ov, T + R]];
    roofline = [[x0 - ov, y1 + ov, T], [x0 - ov, y0 - ov, T + R], [x1 + ov, y0 - ov, T + R], [x1 + ov, y1 + ov, T]];
    eaves = [[x0 - ov, y1 + ov, T], [x1 + ov, y1 + ov, T]];
    peak = onQuad(front, 0.5, 0.85);
  }
  const face = (u, v, w, hh) => [[x0 + u, y1, b + v], [x0 + u + w, y1, b + v], [x0 + u + w, y1, b + v + hh], [x0 + u, y1, b + v + hh]];
  const [du, , dw, dh] = S.door;
  const doorX = x0 + du + dw / 2;
  const pathY0 = S.stilts ? y1 + 16 : y1;
  const chimney = S.chimney ? (() => { const q = onQuad(front, 0.78, 0.55); return { x: q[0], y: q[1], z: q[2], top: T + R + 5 }; })() : null;
  const fenceEnd = x1 + 4;
  return {
    S, x0, x1, y0, y1, ym, b, T, R, front, side, roofline, eaves, peak, chimney, doorX, pathY0, fenceEnd,
    windows: S.windows.map(([u, v, w, hh]) => face(u, v, w, hh)),
    door: face(du, 0, dw, dh),
    wall: [[x1, y1 - 4, b + 3], [x1, y0 + 4, b + 3], [x1, y0 + 4, T - 3], [x1, y1 - 4, T - 3]],
    path: [[doorX - 5, pathY0, 0], [doorX + 5, pathY0, 0], [doorX + 5, FY + 5, 0], [doorX - 5, FY + 5, 0]],
    drive: [[x1 + 6, LD, 0], [LW - 3, LD, 0], [LW - 3, 4, 0], [x1 + 6, 4, 0]],
    driveX: (x1 + 6 + LW - 3) / 2,
    yardL: [x0 + 9, y1 + 31], yardR: [x1 - 12, y1 + 33],
    letterbox: [doorX + 11, FY + 2], palm: [3, y1 + 8],
    fence: [[[2, FY, 6], [doorX - 6, FY, 6]], [[doorX + 6, FY, 6], [fenceEnd, FY, 6]]],
  };
}

const ground = (G) => poly([[0, LD, 0], [LW, LD, 0], [LW, LD, -6], [0, LD, -6]], '#6b4a2e', 'lot-side')
  + poly([[LW, LD, 0], [LW, 0, 0], [LW, 0, -6], [LW, LD, -6]], '#553a24', 'lot-side')
  + poly([[0, 0, 0], [LW, 0, 0], [LW, LD, 0], [0, LD, 0]], null, 'lawn')
  + poly(G.drive, null, 'concrete') + poly(G.path, null, 'pavers');

function houseBody(G, v) {
  const { S, x0, x1, y0, y1, ym, b, T, R } = G;
  const wall = S.walls[v % S.walls.length];
  const roof = S.roofs[v % S.roofs.length];
  const wallSide = shade(wall, 0.8);
  let s = '';
  if (S.stilts) {
    // Up on stilts, with lattice underneath and stairs to the front door
    s += poly([[x1, y1, 0], [x1, y0, 0], [x1, y0, b], [x1, y1, b]], '#24231f') + poly([[x0, y1, 0], [x1, y1, 0], [x1, y1, b], [x0, y1, b]], '#2b2a26');
    for (let x = x0; x < x1; x += 6) s += line([[x, y1, 0], [x + 6, y1, b]], 'lattice') + line([[x + 6, y1, 0], [x, y1, b]], 'lattice');
    for (let y = y0; y < y1; y += 6) s += line([[x1, y + 6, 0], [x1, y, b]], 'lattice') + line([[x1, y, 0], [x1, y + 6, b]], 'lattice');
    for (const x of [x0, (x0 + x1) / 2, x1]) s += line([[x, y1, 0], [x, y1, b]], 'stilt');
    s += line([[x1, y0, 0], [x1, y0, b]], 'stilt');
    const dx = G.doorX - 5;
    s += poly([[dx, y1, b], [dx + 10, y1, b], [dx + 10, y1 + 16, 0], [dx, y1 + 16, 0]], '#c9b79a')
      + poly([[dx + 10, y1, b], [dx + 10, y1 + 16, 0], [dx + 10, y1, 0]], '#a8977c');
    for (let k = 1; k < 5; k++) s += line([[dx, y1 + k * 3.2, b - k * 2.4], [dx + 10, y1 + k * 3.2, b - k * 2.4]], 'step');
  }
  // Walls: the side, then the front
  if (S.roof === 'skillion') {
    const back = T + (R * ((y1 + 3) - y0)) / ((y1 + 3) - (y0 - 3));
    s += poly([[x1, y1, b], [x1, y0, b], [x1, y0, back], [x1, y1, T]], wallSide);
  } else {
    s += poly([[x1, y1, b], [x1, y0, b], [x1, y0, T], [x1, y1, T]], wallSide);
    if (S.roof === 'gable') s += poly([[x1, y1, T], [x1, y0, T], [x1, ym, T + R]], wallSide);
  }
  s += poly([[x0, y1, b], [x1, y1, b], [x1, y1, T], [x0, y1, T]], wall);
  // Weatherboards or brick courses
  if (S.tex) {
    const step = S.tex === 'mortar' ? 2.6 : 3.2;
    let t = '';
    for (let z = b + step; z < T - 0.5; z += step) t += line([[x0, y1, z], [x1, y1, z]], 'tex') + line([[x1, y1, z], [x1, y0, z]], 'tex');
    s += `<g class="${S.tex}">${t}</g>`;
  }
  if (S.band) {
    s += poly([[x0, y1, b + S.band], [x1, y1, b + S.band], [x1, y1, b + S.band + 2.5], [x0, y1, b + S.band + 2.5]], 'rgba(0,0,0,.12)')
      + poly([[x1, y1, b + S.band], [x1, y0, b + S.band], [x1, y0, b + S.band + 2.5], [x1, y1, b + S.band + 2.5]], 'rgba(0,0,0,.16)');
  }
  for (const w of G.windows) {
    s += poly(w, null, 'window') + line([onQuad(w, 0.5, 0), onQuad(w, 0.5, 1)], 'window-bar') + line([onQuad(w, 0, 0.5), onQuad(w, 1, 0.5)], 'window-bar');
  }
  s += poly(G.door, '#6b3a22', 'door');
  const [kx, ky] = P(...onQuad(G.door, 0.8, 0.45));
  s += `<circle class="knob" cx="${f1(kx)}" cy="${f1(ky)}" r="0.9"/>`;
  // The roof
  if (G.side) s += poly(G.side, shade(roof, 0.74));
  s += poly(G.front, S.roof === 'skillion' ? shade(roof, 1.06) : roof);
  if (S.iron) for (let u = 0.04; u < 1; u += 0.06) s += line([onQuad(G.front, u, 0), onQuad(G.front, u, 1)], 'iron');
  else for (let k = 1; k < 6; k++) s += line([onQuad(G.front, 0, k / 6), onQuad(G.front, 1, k / 6)], 'tiles');
  if (G.chimney) { const c = G.chimney; s += box(c.x - 3, c.y - 3, c.z - 2, c.x + 3, c.y + 3, c.top, '#9a4a36'); }
  return s;
}

function fence(G) {
  let s = '';
  for (let x = 3; x <= G.fenceEnd; x += 4) {
    if (Math.abs(x - G.doorX) < 6) continue;
    s += line([[x, FY, 0], [x, FY, 8]], 'picket');
  }
  for (const [a, c] of G.fence) s += line([[a[0], FY, 3], [c[0], FY, 3]], 'rail') + line([a, c], 'rail');
  return s;
}

const letterboxBox = (G, colour) => {
  const [x, y] = G.letterbox;
  return line([[x, y, 0], [x, y, 9]], 'post') + box(x - 3, y - 2, 9, x + 3, y + 2, 14, colour);
};

// ---------- Decorations, where they go ----------
function icicles(points) {
  const scr = onScreen(points);
  let s = `<polyline class="wire" points="${scr.map((p) => p.map(f1).join(',')).join(' ')}"/>`;
  let n = 0;
  for (let i = 0; i < scr.length - 1; i++) {
    const [ax, ay] = scr[i]; const [bx, by] = scr[i + 1];
    const steps = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 3.4));
    for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
      const x = ax + (bx - ax) * (k / steps); const y = ay + (by - ay) * (k / steps);
      const len = 2.5 + ((n * 7) % 4) * 1.2;
      s += `<line class="icicle" x1="${f1(x)}" y1="${f1(y)}" x2="${f1(x)}" y2="${f1(y + len)}"/>${bulb(x, y + len, 0.9, BULB.white, (n % 7) * 0.17)}`;
      n++;
    }
  }
  return s;
}
function garland(points) {
  // A swag of greenery that dips between each hook, with a few bulbs along it
  const scr = onScreen(points);
  const sag = [];
  for (let i = 0; i < scr.length - 1; i++) {
    const [ax, ay] = scr[i]; const [bx, by] = scr[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 9));
    for (let k = 0; k < n; k++) {
      sag.push([ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n)]);
      sag.push([ax + (bx - ax) * ((k + 0.5) / n), ay + (by - ay) * ((k + 0.5) / n) + 2.2]);
    }
  }
  sag.push(scr[scr.length - 1]);
  const d = sag.map((p, i) => `${i ? 'L' : 'M'}${f1(p[0])} ${f1(p[1])}`).join('');
  return `<path class="garland" d="${d}"/>${sag.filter((_, i) => i % 2).map((p, i) => bulb(p[0], p[1], 1.1, BULB[i % 2 ? 'red' : 'gold'], i * 0.2)).join('')}`;
}
function net(q) {
  let s = '';
  const rows = 4; const cols = 9;
  const at = (c, r) => P(...onQuad(q, 0.05 + (c / cols) * 0.9, 0.1 + (r / rows) * 0.78));
  for (let r = 0; r <= rows; r++) s += `<polyline class="wire" points="${[at(0, r), at(cols, r)].map((p) => p.map(f1).join(',')).join(' ')}"/>`;
  for (let c = 0; c <= cols; c += 3) s += `<polyline class="wire" points="${[at(c, 0), at(c, rows)].map((p) => p.map(f1).join(',')).join(' ')}"/>`;
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) { const [x, y] = at(c, r); s += bulb(x, y, 0.9, BULB.white, ((r * 3 + c) % 7) * 0.17); }
  return s;
}
const snowflake = (x, y, r) => {
  let d = '';
  for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3; d += `M${f1(x - Math.cos(a) * r)} ${f1(y - Math.sin(a) * r)}L${f1(x + Math.cos(a) * r)} ${f1(y + Math.sin(a) * r)}`; }
  return `<path class="flake" d="${d}"/>`;
};
function presents(x, y) {
  return box(x - 6, y - 4, 0, x + 1, y + 3, 7, '#d9333d') + box(x + 1, y - 1, 0, x + 7, y + 5, 5, '#2f8f4e') + box(x - 4, y - 3, 7, x + 1, y + 2, 11, '#3f7fd9')
    + bulb(...P(x - 2.5, y + 3, 7), 1.1, BULB.gold) + bulb(...P(x + 4, y + 5, 5), 1.1, BULB.gold, 0.3) + bulb(...P(x - 1.5, y + 2, 11), 1.1, BULB.gold, 0.6);
}
function ute(G) {
  const cx = G.driveX;
  const y = G.y1 - 8;
  const a = cx - 7; const c = cx + 7;
  let s = box(a, y, 3, c, y + 15, 9, '#e9e4da') + box(a, y + 15, 3, c, y + 26, 15, '#e9e4da') + box(a, y + 26, 3, c, y + 34, 9, '#e9e4da');
  s += poly([[c, y + 17, 10], [c, y + 24, 10], [c, y + 24, 14], [c, y + 17, 14]], '#9fc6e6');
  for (const wy of [y + 5, y + 29]) { const [wx, wyy] = P(c, wy, 2.5); s += `<ellipse class="tyre" cx="${f1(wx)}" cy="${f1(wyy)}" rx="3.2" ry="3.8"/>`; }
  s += bulbsAlong(onScreen([[a, y, 9], [c, y, 9], [c, y + 15, 9], [c, y + 15, 15], [c, y + 26, 15], [a, y + 26, 15]]), 'multi', 3.6, 1.1);
  s += bulbsAlong(onScreen([[c, y + 26, 9], [c, y + 34, 9], [a, y + 34, 9]]), 'multi', 3.6, 1.1);
  return s;
}
const wreath = (x, y, r, d0 = 0) => `<g transform="translate(${f1(x)} ${f1(y)})"><circle class="wreath" r="${r}"/>${[0, 1, 2, 3, 4, 5].map((k) => bulb(Math.cos(k * 1.047) * r, Math.sin(k * 1.047) * r, r * 0.27, BULB[k % 2 ? 'red' : 'gold'], d0 + k * 0.13)).join('')}<path class="bow" d="M0 ${r}l-1.6 2.4M0 ${r}l1.6 2.4"/></g>`;

/** The SVG for a decoration in a spot on one block. */
function decorSvg(spot, d, G) {
  switch (d.item) {
    case 'string':
      if (spot === 'roofline') return bulbsAlong(onScreen(G.roofline), d.colour);
      if (spot === 'windows') return G.windows.map((w) => bulbsAlong(onScreen([...w, w[0]]), d.colour, 4.2, 1.1)).join('');
      return G.fence.map((l) => bulbsAlong(onScreen(l), d.colour, 4.6, 1.2)).join('');
    case 'chase': return bulbsAlong(onScreen(G.roofline), 'multi', 4.2, 1.3, true);
    case 'icicles': return icicles(G.eaves);
    case 'garland':
      if (spot === 'eaves') return garland(G.eaves);
      if (spot === 'door') { const q = G.door; return garland([[q[0][0] - 1, q[0][1], q[0][2]], [q[3][0] - 1, q[3][1], q[3][2] + 1], [q[2][0] + 1, q[2][1], q[2][2] + 1], [q[1][0] + 1, q[1][1], q[1][2]]]); }
      return G.fence.map((l) => garland(l)).join('');
    case 'net': return net(G.front);
    case 'sleigh': return stand(...onQuad(G.front, 0.42, 0.42), 0.4, ART.sleigh());
    case 'sign': {
      const [x, y] = P(...onQuad(G.front, 0.5, 0.42));
      return `<g transform="translate(${f1(x)} ${f1(y)}) skewY(26.57)"><rect class="sign-board" x="-16" y="-5" width="32" height="8" rx="1.5"/>
        <text class="sign-text" x="0" y="1.6" style="--c:${BULB.red}">MERRY XMAS</text></g>`;
    }
    case 'star': { const [x, y] = P(...G.peak); return `<path class="bulb-shape" style="--c:#ffcf5a" d="${starPath(x, y - 7, 7)}"/>`; }
    case 'roofSanta': return stand(...G.peak, 0.75, ART.roofSanta());
    case 'chimney': {
      const c = G.chimney;
      return bulbsAlong(onScreen([[c.x - 3, c.y + 3, c.z], [c.x - 3, c.y + 3, c.top], [c.x + 3, c.y + 3, c.top], [c.x + 3, c.y - 3, c.top], [c.x + 3, c.y - 3, c.z + 2]]), 'warm', 2.6, 0.9);
    }
    case 'candles': return G.windows.map((w) => stand(...onQuad(w, 0.5, 0), 0.32, ART.candle())).join('');
    case 'doorWreath': return wreath(...P(...onQuad(G.door, 0.5, 0.74)), 3);
    case 'projector': {
      let s = '';
      [[0.15, 0.3], [0.35, 0.75], [0.55, 0.4], [0.75, 0.8], [0.88, 0.25], [0.25, 0.55], [0.65, 0.15], [0.45, 0.95]].forEach(([u, v]) => { const [x, y] = P(...onQuad(G.wall, u, v)); s += snowflake(x, y, 2.2); });
      return s + box(G.x1 + 5, G.ym - 2, 0, G.x1 + 9, G.ym + 2, 3, '#2b2f36') + bulb(...P(G.x1 + 5, G.ym, 1.6), 0.9, BULB.white);
    }
    case 'wreaths': return [12, 24, G.fenceEnd - 10].map((x, i) => wreath(...P(x, FY, 5), 2.8, i * 0.13)).join('');
    case 'pathLights': {
      let s = '';
      for (let y = G.pathY0 + 4; y < FY; y += 9) {
        for (const x of [G.doorX - 6.5, G.doorX + 6.5]) s += line([[x, y, 0], [x, y, 3.5]], 'post') + bulb(...P(x, y, 3.8), 1.1, BULB.warm, (y % 5) * 0.2);
      }
      return s;
    }
    case 'canes': {
      let s = '';
      for (let y = G.pathY0 + 6; y < FY; y += 11) for (const x of [G.doorX - 6.5, G.doorX + 6.5]) s += stand(x, y, 0, 0.3, ART.cane());
      return s;
    }
    case 'letterbox': {
      const [x, y] = G.letterbox;
      const [bx, by] = P(x, y + 2, 14);
      return letterboxBox(G, '#d9333d') + line([[x, y + 2, 9], [x, y + 2, 14]], 'ribbon') + line([[x - 3, y + 2, 11.5], [x + 3, y + 2, 11.5]], 'ribbon')
        + bulbsAlong(onScreen([[x - 3, y + 2, 14], [x + 3, y + 2, 14], [x + 3, y - 2, 14]]), 'redgreen', 2, 0.8)
        + `<path class="bulb-shape" style="--c:${BULB.gold}" d="M${f1(bx)} ${f1(by)}l-2.4-1.6v3.2zl2.4-1.6v3.2z"/>`;
    }
    case 'ute': return ute(G);
    case 'presents': return spot === 'driveway' ? presents(G.driveX, G.y1 + 6) : presents(...G[spot]);
    case 'palm': return '';
    case 'barbie': {
      const [x, y] = G[spot];
      let s = stand(x, y - 5, 0, 0.42, ART.santaBarbie());
      for (const [lx, ly] of [[x - 6, y - 2], [x + 6, y - 2], [x - 6, y + 2], [x + 6, y + 2]]) s += line([[lx, ly, 0], [lx, ly, 8]], 'bbq-leg');
      s += box(x - 7, y - 3, 8, x + 7, y + 3, 11, '#2b2b2b') + line([[x - 4, y, 11.2], [x - 1, y, 11.2]], 'snag') + line([[x + 1, y + 1, 11.2], [x + 4, y + 1, 11.2]], 'snag');
      s += bulbsAlong(onScreen([[x - 7, y + 3, 11], [x + 7, y + 3, 11], [x + 7, y - 3, 11]]), 'red', 2.4, 0.8);
      const [sx, sy] = P(x, y, 12);
      return `${s}<path class="smoke" d="M${f1(sx)} ${f1(sy)}q-3-4 0-7q3-3 0-7"/>`;
    }
    default: {
      const k = { santa: 0.6, reindeer: 0.55, roos: 0.6, flamingo: 0.6, tree: 0.62, snowman: 0.5, nativity: 0.55, croc: 0.5, hoist: 0.6 }[d.item];
      return stand(...G[spot], 0, k, ART[d.item]());
    }
  }
}

/** The area you drop things on, for each spot. */
function spotShape(spot, G) {
  const rect = ([x, y], w, top, bottom) => `<rect class="hit" x="${f1(x - w / 2)}" y="${f1(y - top)}" width="${w}" height="${f1(top + bottom)}" rx="3"/>`;
  switch (spot) {
    case 'roofline': return `<polyline class="hit-line" points="${pts(G.roofline)}"/>`;
    case 'eaves': return `<polyline class="hit-line" points="${pts(G.eaves)}"/>`;
    case 'roof': return `<polygon class="hit" points="${pts(G.front.map((p) => lerp(p, onQuad(G.front, 0.5, 0.5), 0.15)))}"/>`;
    case 'peak': return rect(P(...G.peak), 16, 16, 4);
    case 'chimney': { const c = G.chimney; return rect(P(c.x, c.y, c.top), 12, 3, c.top - c.z + 4); }
    case 'windows': return `<g>${G.windows.map((w) => `<polygon class="hit" points="${pts([lerp(w[0], w[2], -0.15), lerp(w[1], w[3], -0.15), lerp(w[2], w[0], -0.15), lerp(w[3], w[1], -0.15)])}"/>`).join('')}</g>`;
    case 'door': return `<polygon class="hit" points="${pts(G.door)}"/>`;
    case 'wall': return `<polygon class="hit" points="${pts(G.wall)}"/>`;
    case 'fence': return `<polygon class="hit" points="${pts([[1, FY, -1], [G.fenceEnd + 1, FY, -1], [G.fenceEnd + 1, FY, 10], [1, FY, 10]])}"/>`;
    case 'yardL': case 'yardR': return rect(P(...G[spot]), 30, 36, 7);
    case 'path': return `<polygon class="hit" points="${pts(G.path)}"/>`;
    case 'letterbox': return rect(P(...G.letterbox), 12, 18, 4);
    case 'driveway': return `<polygon class="hit" points="${pts(G.drive)}"/>`;
    case 'palm': return rect(P(...G.palm), 26, 42, 4);
    default: return '';
  }
}
// Later ones sit on top, where spots overlap
const SPOT_ORDER = ['wall', 'roof', 'chimney', 'windows', 'door', 'driveway', 'path', 'palm', 'yardL', 'yardR', 'fence', 'letterbox', 'eaves', 'roofline', 'peak'];

/** One whole block: ground, house, decorations (back to front), fence, and the spots to drop on. */
function lotSvg(hi) {
  const [owner, , style] = street().houses[hi];
  const G = geos[hi];
  const d = decor[hi];
  const on = (spot) => (d[spot] ? `<g class="decor">${decorSvg(spot, d[spot], G)}</g>` : '');
  const standing = [];
  if (G.S.palm) standing.push([G.palm[0] + G.palm[1], `<g class="dim">${stand(...G.palm, 0, 0.7, ART.palm(false))}</g>${d.palm ? `<g class="decor">${stand(...G.palm, 0, 0.7, ART.palm(true))}</g>` : ''}`]);
  for (const spot of ['yardL', 'yardR']) standing.push([G[spot][0] + G[spot][1], on(spot)]);
  standing.push([G.driveX + G.y1, on('driveway')]);
  standing.sort((a, b) => a[0] - b[0]);
  const spots = SPOT_ORDER.filter((s) => STYLES[style].spots.includes(s)).map((spot) => {
    const label = `${SPOTS[spot].name}: ${d[spot] ? nameOf(d[spot]) : 'empty'}`;
    return `<g class="spot${d[spot] ? ' is-filled' : ''}" data-spot="${spot}" role="button" tabindex="-1" aria-label="${label}">${spotShape(spot, G)}</g>`;
  }).join('');
  return `<svg class="lot-svg" viewBox="-116 -50 224 168" role="group" aria-label="${owner}’s place">
    <g class="dim">${ground(G)}${houseBody(G, hi + level)}</g>
    ${['wall', 'windows', 'door', 'roof', 'eaves', 'roofline', 'chimney', 'peak'].map(on).join('')}
    ${on('path')}
    ${standing.map(([, s]) => s).join('')}
    <g class="dim fence">${fence(G)}</g>${on('fence')}
    ${d.letterbox ? on('letterbox') : `<g class="dim">${letterboxBox(G, '#8d939c')}</g>`}
    <g class="spots">${spots}</g>
  </svg>`;
}

// ---------- State ----------
let level = 0;
let decor = []; // per house: { spot: { item, colour? } | null }
let geos = [];
let night = false;
/** What you're holding: { d, from: { house, spot } | null (the tray) }. */
let held = null;
const bestStars = readBest('street-stars', {});
const bestCache = new Map();
const bestFor = (i) => { if (!bestCache.has(i)) bestCache.set(i, bestPossible(STREETS[i]).best); return bestCache.get(i); };

const street = () => STREETS[level];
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
  const nav = $('levels'); const cur = nav.querySelector('.is-current');
  if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
}

function loadLevel(i) {
  setNight(false);
  level = i;
  held = null;
  decor = street().houses.map(([, , style]) => emptyHouse(style));
  geos = street().houses.map(([, , style]) => geometry(style));
  $('results').hidden = true;
  $('streetName').textContent = street().name;
  $('houses').replaceChildren(...street().houses.map(([owner, request], hi) => h('article', { class: 'house', dataset: { house: String(hi) } },
    h('div', { class: 'house-tag' }, h('strong', null, owner), h('span', null, `“${REQUESTS[request].text(street().fuse)}”`)),
    h('div', { class: 'house-card', hidden: '' }),
    h('div', { class: 'house-art' }),
    h('div', { class: 'house-meta' },
      h('span', { class: 'fuse' }, h('span', { class: 'fuse-label' }, 'Power'), h('span', { class: 'fuse-bar' }, h('span', { class: 'fuse-fill' })), h('span', { class: 'fuse-num' })),
      h('span', { class: 'house-count' })))));
  buildTray();
  renderLevels();
  street().houses.forEach((_, hi) => drawLot(hi));
  refresh();
  $('scene').scrollLeft = 0;
}

function drawLot(hi) {
  document.querySelector(`.house[data-house="${hi}"] .house-art`).innerHTML = lotSvg(hi);
}

/** Bring the fuses, the tray and the spots you can drop on up to date. */
function refresh() {
  const { fuse } = street();
  document.querySelectorAll('.house').forEach((el, hi) => {
    const power = powerOf(decor[hi]);
    el.querySelector('.fuse-fill').style.width = `${Math.min(100, (power / fuse) * 100)}%`;
    el.querySelector('.fuse').classList.toggle('is-over', power > fuse);
    el.querySelector('.fuse').classList.toggle('is-near', power <= fuse && power >= fuse - 1);
    el.querySelector('.fuse-num').textContent = `${power} of ${fuse}`;
    const n = Object.values(decor[hi]).filter(Boolean).length;
    el.querySelector('.house-count').textContent = `${n} decoration${n === 1 ? '' : 's'}`;
  });
  updateTray();
  markTargets();
  hint();
}

// ---------- The tray ----------
const rankOf = (item) => Math.min(...SPOT_IDS.map((s, i) => (SPOTS[s].items.includes(item) ? i : 99)));
let ICON_G = null;
const left = () => trayLeft(street(), decor);
function buildTray() {
  ICON_G ??= geometry('cottage');
  const keys = Object.keys(street().tray).sort((a, b) => rankOf(fromKey(a).item) - rankOf(fromKey(b).item));
  $('trayItems').replaceChildren(...keys.map((key) => {
    const d = fromKey(key);
    const art = h('span', { class: 'chip-art', 'aria-hidden': 'true' });
    const chip = h('button', { type: 'button', class: 'tray-chip', dataset: { key } },
      art, h('span', { class: 'chip-name' }, nameOf(d)),
      h('span', { class: 'chip-facts' }, h('span', { class: 'chip-power' }, `${ITEMS[d.item].power} power`), h('span', { class: 'chip-count' })));
    art.innerHTML = `<svg>${iconSvg(d)}</svg>`;
    chip.addEventListener('click', () => {
      if (Date.now() < noClickUntil || night) return;
      if (held && !held.from && keyOf(held.d) === key) { drop(); return; }
      putBack();
      held = { d, from: null };
      refresh();
    });
    chip.addEventListener('pointerdown', (e) => pressStart(e, () => (left()[key] > 0 ? { d, from: null } : null)));
    return chip;
  }));
  // Fit each little picture to what's drawn in it
  for (const svg of $('trayItems').querySelectorAll('.chip-art svg')) {
    const bb = svg.getBBox();
    const pad = 1.5;
    if (bb.width) svg.setAttribute('viewBox', `${f1(bb.x - pad)} ${f1(bb.y - pad)} ${f1(bb.width + pad * 2)} ${f1(bb.height + pad * 2)}`);
  }
}
/** A little picture of a decoration: drawn where it'd go on a cottage. */
function iconSvg(d) {
  const spot = SPOT_IDS.find((s) => SPOTS[s].items.includes(d.item));
  const G = ICON_G;
  if (d.item === 'palm') return stand(0, 0, 0, 0.7, ART.palm(true));
  if (d.item === 'chimney') { const c = G.chimney; return box(c.x - 3, c.y - 3, c.z - 2, c.x + 3, c.y + 3, c.top, '#9a4a36') + decorSvg('chimney', d, G); }
  if (d.item === 'projector') return poly(G.wall, '#c9d6e3') + decorSvg('wall', d, G);
  if (d.item === 'candles') return poly(G.windows[0], '#a9c4dd') + decorSvg(spot, d, { ...G, windows: G.windows.slice(0, 1) });
  if (d.item === 'doorWreath') return poly(G.door, '#6b3a22') + decorSvg(spot, d, G);
  if (d.item === 'letterbox') return decorSvg('letterbox', d, G);
  return decorSvg(spot, d, G);
}
function updateTray() {
  const l = left();
  let total = 0;
  for (const chip of $('trayItems').querySelectorAll('.tray-chip')) {
    const { key } = chip.dataset;
    const d = fromKey(key);
    const mine = Boolean(held && keyOf(held.d) === key);
    // What you're holding from the tray isn't on a house yet: it shows as in your hand
    const n = Math.max(0, l[key] - (mine && !held.from ? 1 : 0));
    total += n;
    chip.querySelector('.chip-count').textContent = `×${n}`;
    chip.classList.toggle('is-empty', n <= 0 && !mine);
    chip.classList.toggle('is-held', mine);
    chip.setAttribute('aria-label', `${nameOf(d)}, ${ITEMS[d.item].power} power, ${n} left`);
    chip.setAttribute('aria-pressed', String(mine));
    chip.disabled = night || (n <= 0 && !mine);
  }
  $('trayCount').textContent = `${total} left`;
}

// ---------- Holding, dragging and dropping ----------
const fits = (spot, d) => SPOTS[spot].items.includes(d.item);
function markTargets() {
  $('scene').classList.toggle('is-holding', Boolean(held));
  document.querySelectorAll('.house').forEach((el, hi) => {
    const [, request] = street().houses[hi];
    for (const g of el.querySelectorAll('.spot')) {
      const ok = Boolean(held) && fits(g.dataset.spot, held.d);
      g.classList.toggle('is-target', ok);
      g.classList.toggle('is-meh', ok && Boolean(REQUESTS[request].allows) && !REQUESTS[request].allows(held.d));
      g.setAttribute('tabindex', !night && (held ? ok : g.classList.contains('is-filled')) ? '0' : '-1');
    }
  });
}

function hint(over = null) {
  let text;
  if (night) text = 'The judges are out. Change the decorations to have another go.';
  else if (!held) text = 'Drag a decoration from the tray onto a house, or tap one and then tap where it goes. Tap a decoration on a house to move it.';
  else if (over) {
    const [owner, request] = street().houses[over.hi];
    const was = decor[over.hi][over.spot];
    const after = powerOf(decor[over.hi]) - (was ? ITEMS[was.item].power : 0) + ITEMS[held.d.item].power;
    const { allows } = REQUESTS[request];
    text = `${SPOTS[over.spot].name} at ${owner}’s${allows ? (allows(held.d) ? ': ticks their box.' : ': not what they asked for.') : '.'} Power ${after} of ${street().fuse}${after > street().fuse ? ', that’ll blow the fuse!' : '.'}${was ? ` The ${nameOf(was).toLowerCase()} goes back in the tray.` : ''}`;
  } else text = `${nameOf(held.d)}, ${ITEMS[held.d.item].power} power. Put it on one of the glowing spots${held.from ? ', or back in the tray' : ''}. Esc to ${held.from ? 'put it back' : 'cancel'}.`;
  $('streetHelp').textContent = text;
}

/** Put what you're holding on a spot (what was there goes back in the tray). */
function place(hi, spot) {
  if (!held || !fits(spot, held.d)) return;
  const { d } = held;
  const fromTray = !held.from;
  decor[hi][spot] = { ...d };
  held = null;
  // Tapping from the tray: keep hold of it if there's more, so a few can go out quickly
  if (fromTray && !dragging && left()[keyOf(d)] > 0) held = { d, from: null };
  drawLot(hi);
  refresh();
}
/** Let go of what you're holding: back where it came from. */
function putBack() {
  if (!held) return;
  const { from, d } = held;
  held = null;
  if (from && !decor[from.house][from.spot]) { decor[from.house][from.spot] = d; drawLot(from.house); }
}
function drop() { putBack(); refresh(); }
/** Into the tray: off the house for good. */
function toTray() { held = null; refresh(); }
/** Pick a decoration up off a house. */
function lift(hi, spot) {
  const d = decor[hi][spot];
  if (!d) return null;
  decor[hi][spot] = null;
  drawLot(hi);
  return { d, from: { house: hi, spot } };
}

const spotAt = (x, y) => {
  const g = document.elementFromPoint(x, y)?.closest?.('.spot');
  const el = g?.closest('.house');
  return g && el ? { g, hi: Number(el.dataset.house), spot: g.dataset.spot } : null;
};

// Pressing on a chip or a decoration: a drag once it moves, otherwise a tap (handled by click)
let press = null;
let dragging = false;
let noClickUntil = 0;
let overNow = null;
const ghost = $('dragGhost');
function setOver(target) {
  if (overNow?.g === target?.g) return;
  overNow?.g.classList.remove('is-over');
  target?.g.classList.add('is-over');
  overNow = target;
  hint(target);
}
function pressStart(e, take) {
  if (e.button !== 0 || night) return;
  press = { x: e.clientX, y: e.clientY, id: e.pointerId, take };
}
addEventListener('pointermove', (e) => {
  if (!press || e.pointerId !== press.id) return;
  if (!dragging) {
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 8) return;
    putBack();
    const got = press.take();
    if (!got) { press = null; return; }
    held = got;
    dragging = true;
    const icon = document.querySelector(`.tray-chip[data-key="${keyOf(held.d)}"] .chip-art svg`);
    ghost.replaceChildren(...(icon ? [icon.cloneNode(true)] : []));
    ghost.hidden = false;
    document.body.classList.add('is-dragging');
    refresh();
  }
  e.preventDefault();
  ghost.style.transform = `translate(${e.clientX - 30}px, ${e.clientY - 56}px)`;
  const over = spotAt(e.clientX, e.clientY);
  setOver(over && over.g.classList.contains('is-target') ? over : null);
  // Near either end of the street, scroll it along
  const scene = $('scene');
  const r = scene.getBoundingClientRect();
  if (e.clientY > r.top && e.clientY < r.bottom) {
    if (e.clientX < r.left + 40) scene.scrollLeft -= 10;
    else if (e.clientX > r.right - 40) scene.scrollLeft += 10;
  }
}, { passive: false });
function endDrag(e, cancelled) {
  if (!press || e.pointerId !== press.id) return;
  press = null;
  if (!dragging) return;
  noClickUntil = Date.now() + 300;
  ghost.hidden = true;
  document.body.classList.remove('is-dragging');
  setOver(null);
  const over = cancelled ? null : spotAt(e.clientX, e.clientY);
  if (over && fits(over.spot, held.d)) { place(over.hi, over.spot); dragging = false; return; }
  dragging = false;
  if (!cancelled && held.from && document.elementFromPoint(e.clientX, e.clientY)?.closest('#tray')) { toTray(); return; }
  drop();
}
addEventListener('pointerup', (e) => endDrag(e, false));
addEventListener('pointercancel', (e) => endDrag(e, true));

// Tapping (or Enter on) a spot: put down what you're holding, or pick up what's there
function useSpot(g) {
  if (night || Date.now() < noClickUntil) return;
  const hi = Number(g.closest('.house').dataset.house);
  const { spot } = g.dataset;
  if (held) {
    if (!fits(spot, held.d)) return;
    place(hi, spot);
    document.querySelector(`.house[data-house="${hi}"] .spot[data-spot="${spot}"]`)?.focus();
    return;
  }
  if (decor[hi][spot]) {
    held = lift(hi, spot);
    refresh();
    document.querySelector('.spot.is-target')?.focus();
  }
}
$('houses').addEventListener('click', (e) => {
  const g = e.target.closest('.spot');
  if (g) useSpot(g);
  else if (held && Date.now() >= noClickUntil) drop();
});
$('houses').addEventListener('keydown', (e) => {
  const g = e.target.closest('.spot');
  if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); useSpot(g); }
});
$('houses').addEventListener('pointerdown', (e) => {
  const g = e.target.closest('.spot.is-filled');
  if (!g || held) return;
  const hi = Number(g.closest('.house').dataset.house);
  const { spot } = g.dataset;
  pressStart(e, () => lift(hi, spot));
});
$('houses').addEventListener('pointerover', (e) => {
  if (dragging || !held) return;
  const g = e.target.closest('.spot.is-target');
  setOver(g ? { g, hi: Number(g.closest('.house').dataset.house), spot: g.dataset.spot } : null);
});
$('houses').addEventListener('focusin', (e) => {
  const g = e.target.closest('.spot.is-target');
  if (held && g) setOver({ g, hi: Number(g.closest('.house').dataset.house), spot: g.dataset.spot });
});
$('tray').addEventListener('click', (e) => { if (held?.from && !e.target.closest('.tray-chip')) toTray(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && held) drop(); });
$('resetBtn').addEventListener('click', () => {
  if (night) return;
  held = null;
  decor = street().houses.map(([, , style]) => emptyHouse(style));
  street().houses.forEach((_, hi) => drawLot(hi));
  refresh();
});

// ---------- Switching on, and the judges ----------
function setNight(on) {
  night = on;
  if (on) putBack();
  $('scene').classList.toggle('is-night', on);
  $('tray').classList.toggle('is-off', on);
  $('goBtn').textContent = on ? 'Change the decorations' : 'Switch on the lights';
  if (!on) {
    for (const c of document.querySelectorAll('.house-card')) c.hidden = true;
    document.querySelectorAll('.house').forEach((el) => el.classList.remove('is-blown'));
    $('ute').style.transform = '';
    $('ute').classList.remove('is-driving');
  }
  if (decor.length && document.querySelector('.house')) refresh();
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
      : `The elves reckon they could get ${best} out of this lot of decorations. ${stars ? 'Reckon you can get closer?' : 'Get a star to unlock the next street.'}`),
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

// Phones on their side: the street fills the screen, and the streets are in a menu
phoneMenu({ onOpen: () => {} });
