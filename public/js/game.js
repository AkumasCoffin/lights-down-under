// Present Drop: Santa flies over an Aussie street on a warm Christmas Eve. Drop presents down the
// chimneys; every house you hit lights up. One minute, as many chimneys as you can.
// Houses and presents are drawn on a canvas; the sleigh is the Santa Tracker's own drawing.
import { mountFestoon } from './lights.js';
import * as art from './santa-art.js';

mountFestoon(document.getElementById('festoon'));
for (const el of document.querySelectorAll('[data-art]')) el.innerHTML = art[el.dataset.art];

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const sleighEl = $('gameSleigh');
sleighEl.innerHTML = art.sleigh;
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ROUND_S = 60;
const H = 540; // the game is worked out in these units, whatever the canvas size
const GROUND = H - 56;
const GRAVITY = 950;
const COOLDOWN = 0.28;
const BEST_KEY = 'ldu-present-drop-best';
const BULBS = ['#ff5a5f', '#ffb547', '#3fd06b', '#5aaeff', '#ff7bd5'];
const PRESENTS = ['#e23c45', '#ffb547', '#2fa84f', '#4a9bdd', '#ff7bd5'];
const WALLS = ['#e9d8c2', '#c9dbe8', '#f0e3b5', '#d9c9e6', '#cfe3cf', '#f2cfc0'];
const ROOFS = ['#8c3b32', '#4b5d73', '#7a4a2a', '#5b4a6e', '#3f6650'];

let W = 960;
let scale = 1; // canvas pixels per game unit
let cssScale = 1; // page pixels per game unit
let state = 'ready'; // ready | playing | paused | over
let t = 0; // seconds into the round
let score = 0;
let combo = 1;
let delivered = 0;
let thrown = 0;
let cooldown = 0;
let houses = [];
let presents = [];
let popups = [];
let hillShift = 0;
let nextGap = 0;
let stars = [];
let flakes = [];

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const speed = () => 170 + 150 * Math.min(1, t / ROUND_S);
const sleighX = () => W * 0.26;
const sleighY = () => 78 + Math.sin(performance.now() / 420) * 7;

// ---------- Sizing ----------
function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  cssScale = r.height / H;
  scale = cssScale * dpr;
  W = (r.width / r.height) * H;
  stars = Array.from({ length: Math.round(W / 9) }, () => ({ x: rand(0, W), y: rand(0, H * 0.55), r: rand(0.4, 1.4), p: rand(0, 6) }));
  flakes = REDUCED ? [] : Array.from({ length: 26 }, () => ({ x: rand(0, W), y: rand(0, H), v: rand(14, 34), r: rand(0.8, 2) }));
  sleighEl.style.setProperty('--size', `${(r.height / H) * 150}px`);
}
new ResizeObserver(resize).observe(canvas);

// ---------- The street ----------
function makeHouse(x) {
  const w = rand(130, 205);
  const wallH = rand(80, 125);
  const roofH = rand(42, 72);
  const wallTop = GROUND - wallH;
  const cw = 26;
  const side = Math.random() < 0.5 ? rand(0.18, 0.34) : rand(0.6, 0.76);
  const house = { x, w, roofH, wallTop };
  const cx = x + w * side - cw / 2;
  const chimneyTop = Math.min(roofAt(house, cx), roofAt(house, cx + cw)) - rand(24, 34);
  return {
    x, w, wallH, roofH, wallTop, cw, cx, chimneyTop,
    wall: pick(WALLS),
    roof: pick(ROOFS),
    star: Math.random() < 0.2, // a big lights display: worth more
    lit: false,
    litAt: 0,
    tree: Math.random() < 0.55 ? { dx: rand(-40, -24), h: rand(60, 110) } : null,
  };
}

/** Height of the roof line at px (the roof overhangs the walls by 8 each side). */
function roofAt(house, px) {
  const left = house.x - 8;
  const right = house.x + house.w + 8;
  const apex = house.x + house.w / 2;
  const k = px < apex ? (px - left) / (apex - left) : (right - px) / (right - apex);
  return house.wallTop - house.roofH * Math.max(0, Math.min(1, k));
}

function resetStreet() {
  houses = [];
  let x = W * 0.45;
  while (x < W + 200) {
    const house = makeHouse(x);
    houses.push(house);
    x += house.w + rand(70, 170);
  }
  nextGap = rand(70, 170);
}

function moveStreet(dt) {
  const dx = speed() * dt;
  hillShift += dx * 0.25;
  for (const house of houses) {
    house.x -= dx;
    house.cx -= dx;
  }
  houses = houses.filter((house) => house.x + house.w > -60);
  const last = houses[houses.length - 1];
  if (!last || last.x + last.w + nextGap < W + 40) {
    houses.push(makeHouse((last ? last.x + last.w : W) + nextGap));
    nextGap = rand(70, 170);
  }
}

// ---------- Presents ----------
function drop() {
  if (state === 'ready' || state === 'over') { startRound(); return; }
  if (state === 'paused') { state = 'playing'; return; }
  if (state !== 'playing' || cooldown > 0) return;
  cooldown = COOLDOWN;
  thrown++;
  presents.push({ x: sleighX() - 50, y: sleighY() + 14, vy: 40, color: pick(PRESENTS), spin: rand(-3, 3), a: 0 });
}

function popup(x, y, text, good) {
  popups.push({ x, y, text, good, life: 1 });
}

function movePresents(dt) {
  for (const p of presents) {
    const prevY = p.y;
    p.vy += GRAVITY * dt;
    p.y += p.vy * dt;
    p.a += p.spin * dt;
    for (const house of houses) {
      // Down the chimney: it passed the chimney's mouth this frame, inside its edges.
      if (!house.lit && prevY <= house.chimneyTop && p.y >= house.chimneyTop && p.x > house.cx + 2 && p.x < house.cx + house.cw - 2) {
        house.lit = true;
        house.litAt = t;
        delivered++;
        const points = 10 * combo * (house.star ? 3 : 1);
        score += points;
        popup(house.cx + house.cw / 2, house.chimneyTop - 10, combo > 1 ? `+${points}  x${combo}` : `+${points}`, true);
        combo = Math.min(5, combo + 1);
        p.done = true;
        break;
      }
      // Landed on a roof or bounced off the chimney.
      if (p.x > house.x - 8 && p.x < house.x + house.w + 8 && p.y >= roofAt(house, p.x)) {
        miss(p);
        break;
      }
      if (p.x > house.cx && p.x < house.cx + house.cw && p.y > house.chimneyTop + 4 && p.y < house.wallTop) {
        miss(p);
        break;
      }
    }
    if (!p.done && p.y >= GROUND - 6) miss(p);
  }
  presents = presents.filter((p) => !p.done);
}

function miss(p) {
  p.done = true;
  if (combo > 1) popup(p.x, p.y - 14, 'Combo lost', false);
  combo = 1;
}

// ---------- Drawing ----------
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#071430');
  g.addColorStop(0.7, '#17305e');
  g.addColorStop(1, '#2b3f6e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const now = performance.now() / 1000;
  ctx.fillStyle = '#fff';
  for (const s of stars) {
    ctx.globalAlpha = REDUCED ? 0.7 : 0.45 + 0.4 * Math.sin(now * 1.5 + s.p);
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // The moon
  ctx.fillStyle = 'rgba(255, 240, 200, 0.12)';
  ctx.beginPath();
  ctx.arc(W * 0.82, 92, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath();
  ctx.arc(W * 0.82, 92, 34, 0, Math.PI * 2);
  ctx.fill();
  // Far hills, drifting slowly
  ctx.fillStyle = '#132a4d';
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W + 20; x += 20) {
    const wx = x + hillShift;
    ctx.lineTo(x, GROUND - 70 - Math.sin(wx / 160) * 26 - Math.sin(wx / 63) * 9);
  }
  ctx.lineTo(W, H);
  ctx.fill();
}

function gumTree(x, h) {
  ctx.fillStyle = '#3b2a1f';
  ctx.fillRect(x - 3, GROUND - h * 0.55, 6, h * 0.55);
  ctx.fillStyle = '#1f3d2c';
  for (const [dx, dy, r] of [[0, -0.75, 0.24], [-0.16, -0.6, 0.19], [0.17, -0.62, 0.2], [0.02, -0.92, 0.17]]) {
    ctx.beginPath();
    ctx.ellipse(x + dx * h, GROUND + dy * h, r * h * 1.15, r * h * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function bulbRow(points, lit, now, phase) {
  ctx.strokeStyle = '#0d1424';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  points.forEach(([x, y], i) => {
    const color = BULBS[(i + phase) % BULBS.length];
    if (lit) {
      const on = REDUCED || Math.sin(now * 3 + i * 1.7) > -0.6;
      ctx.globalAlpha = on ? 0.28 : 0.1;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y + 4, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = on ? 1 : 0.55;
    } else {
      ctx.globalAlpha = 0.35;
    }
    ctx.fillStyle = lit ? color : '#556079';
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 2.4, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });
}

function drawHouse(house, now) {
  const { x, w, wallTop } = house;
  if (house.tree) gumTree(x + house.tree.dx, house.tree.h);
  // Glow on the ground once it's lit
  if (house.lit) {
    const glow = ctx.createRadialGradient(x + w / 2, GROUND, 10, x + w / 2, GROUND, w);
    glow.addColorStop(0, 'rgba(255, 200, 110, 0.35)');
    glow.addColorStop(1, 'rgba(255, 200, 110, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - w / 2, GROUND - w, w * 2, w + 60);
  }
  // Walls
  ctx.fillStyle = house.lit ? house.wall : shade(house.wall);
  ctx.fillRect(x, wallTop, w, house.wallH);
  // Windows and door
  const winLit = house.lit ? '#ffd56b' : '#22355a';
  ctx.fillStyle = winLit;
  const wy = wallTop + house.wallH * 0.28;
  ctx.fillRect(x + w * 0.12, wy, w * 0.2, house.wallH * 0.28);
  ctx.fillRect(x + w * 0.68, wy, w * 0.2, house.wallH * 0.28);
  ctx.fillStyle = house.lit ? '#6a3b22' : '#2a2030';
  ctx.fillRect(x + w * 0.43, GROUND - house.wallH * 0.48, w * 0.14, house.wallH * 0.48);
  // Chimney (behind the roof edge)
  ctx.fillStyle = '#7c4a3a';
  ctx.fillRect(house.cx, house.chimneyTop, house.cw, wallTop - house.chimneyTop);
  ctx.fillStyle = '#5c3428';
  ctx.fillRect(house.cx - 3, house.chimneyTop, house.cw + 6, 7);
  if (!house.lit) {
    // A soft target ring over chimneys still waiting for a present
    ctx.strokeStyle = 'rgba(255, 213, 107, 0.55)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(house.cx + house.cw / 2, house.chimneyTop, house.cw * 0.75, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Roof
  ctx.fillStyle = house.lit ? house.roof : shade(house.roof);
  ctx.beginPath();
  ctx.moveTo(x - 8, wallTop);
  ctx.lineTo(x + w / 2, wallTop - house.roofH);
  ctx.lineTo(x + w + 8, wallTop);
  ctx.closePath();
  ctx.fill();
  // Fairy lights along the eaves and up the roof
  const pts = [];
  for (let i = 0; i <= 8; i++) pts.push([x - 6 + ((w + 12) * i) / 8, wallTop + 1]);
  bulbRow(pts, house.lit, now, 0);
  const ridge = [];
  for (let i = 0; i <= 6; i++) {
    const px = x - 6 + ((w / 2 + 6) * i) / 6;
    ridge.push([px, roofAt(house, px) + 1]);
  }
  for (let i = 1; i <= 6; i++) {
    const px = x + w / 2 + ((w / 2 + 6) * i) / 6;
    ridge.push([px, roofAt(house, px) + 1]);
  }
  bulbRow(ridge, house.lit, now, 2);
  // A big display gets a star on top
  if (house.star) star(x + w / 2, wallTop - house.roofH - 12, house.lit ? '#ffd56b' : '#8a7a4e', house.lit);
}

function star(cx, cy, color, glow) {
  if (glow) {
    ctx.fillStyle = 'rgba(255, 213, 107, 0.25)';
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 4.5 : 11;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.fill();
}

function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(v * 0.42 + 18);
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255) + 14})`;
}

function drawPresent(p) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.a);
  ctx.fillStyle = p.color;
  ctx.fillRect(-8, -7, 16, 14);
  ctx.fillStyle = '#fff6d8';
  ctx.fillRect(-1.5, -7, 3, 14);
  ctx.fillRect(-8, -1.5, 16, 3);
  ctx.strokeStyle = '#fff6d8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(-3.5, -9, 3.5, 2.2, -0.4, 0, Math.PI * 2);
  ctx.ellipse(3.5, -9, 3.5, 2.2, 0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawGround() {
  ctx.fillStyle = '#1d3b2a';
  ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = '#2a2f3a';
  ctx.fillRect(0, GROUND + 18, W, 22);
  ctx.fillStyle = 'rgba(255, 230, 150, 0.6)';
  const off = (hillShift * 4) % 60;
  for (let x = -off; x < W; x += 60) ctx.fillRect(x, GROUND + 28, 26, 2.5);
}

function drawPopups(dt) {
  ctx.textAlign = 'center';
  ctx.font = `800 20px ${getComputedStyle(document.body).fontFamily}`;
  for (const p of popups) {
    p.life -= dt * 0.9;
    p.y -= 40 * dt;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.good ? '#ffd56b' : '#ff9a9a';
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
  popups = popups.filter((p) => p.life > 0);
}

function drawSnow(dt) {
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  for (const f of flakes) {
    f.y += f.v * dt;
    f.x -= speed() * dt * 0.15;
    if (f.y > GROUND) { f.y = -4; f.x = rand(0, W); }
    if (f.x < -4) f.x = W + 4;
    ctx.moveTo(f.x + f.r, f.y);
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
  }
  ctx.fill();
}

// ---------- The loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state === 'playing') {
    t += dt;
    cooldown = Math.max(0, cooldown - dt);
    moveStreet(dt);
    movePresents(dt);
    if (t >= ROUND_S) endRound();
    updateHud();
  }
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  drawSky();
  const secs = now / 1000;
  for (const house of houses) drawHouse(house, secs);
  drawGround();
  for (const p of presents) drawPresent(p);
  drawSnow(state === 'paused' ? 0 : dt);
  drawPopups(state === 'paused' ? 0 : dt);
  if (state === 'paused') {
    ctx.fillStyle = 'rgba(4, 10, 24, 0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = `800 30px ${getComputedStyle(document.body).fontFamily}`;
    ctx.fillText('Paused. Tap or press space to carry on.', W / 2, H / 2);
  }
  sleighEl.style.transform = `translate(${(sleighX() * cssScale).toFixed(1)}px, ${(sleighY() * cssScale).toFixed(1)}px)`;
  requestAnimationFrame(frame);
}

// ---------- Rounds and the scoreboard ----------
let lastHud = '';
function updateHud() {
  const left = Math.max(0, Math.ceil(ROUND_S - t));
  const key = `${score}|${left}|${combo}|${delivered}`;
  if (key === lastHud) return;
  lastHud = key;
  $('hudScore').textContent = score.toLocaleString('en-AU');
  $('hudTime').textContent = `0:${String(left).padStart(2, '0')}`;
  $('hudCombo').textContent = `x${combo}`;
  $('hudCombo').parentElement.classList.toggle('is-hot', combo > 1);
  $('hudHouses').textContent = delivered;
}

function startRound() {
  t = 0;
  score = 0;
  combo = 1;
  delivered = 0;
  thrown = 0;
  presents = [];
  popups = [];
  resetStreet();
  state = 'playing';
  $('overlay').hidden = true;
  lastHud = '';
  updateHud();
  canvas.focus({ preventScroll: true });
}

function endRound() {
  state = 'over';
  const best = Math.max(score, Number(localStorage.getItem(BEST_KEY)) || 0);
  const isBest = score > 0 && score >= best;
  localStorage.setItem(BEST_KEY, String(best));
  const accuracy = thrown ? Math.round((delivered / thrown) * 100) : 0;
  $('overlayTitle').textContent = isBest ? 'New best score!' : 'Time’s up!';
  $('overlayText').textContent = `${score.toLocaleString('en-AU')} points. You lit up ${delivered} ${delivered === 1 ? 'house' : 'houses'}, and ${accuracy}% of your presents went down a chimney.`;
  $('overlayBest').textContent = `Your best: ${best.toLocaleString('en-AU')}`;
  $('overlayBest').hidden = false;
  $('playBtn').textContent = 'Play again';
  $('overlay').hidden = false;
  $('playBtn').focus({ preventScroll: true });
}

function pause(paused) {
  if (paused && state === 'playing') state = 'paused';
  else if (!paused && state === 'paused') state = 'playing';
}

// ---------- Controls ----------
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); drop(); });
document.addEventListener('keydown', (e) => {
  if (e.target.closest?.('a, button, input, textarea')) return; // buttons work as normal
  if (e.code === 'Space' || e.code === 'ArrowDown') {
    e.preventDefault();
    drop();
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    pause(state === 'playing');
  }
});
$('playBtn').addEventListener('click', (e) => { e.preventDefault(); startRound(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });

const best = Number(localStorage.getItem(BEST_KEY)) || 0;
if (best) {
  $('overlayBest').textContent = `Your best: ${best.toLocaleString('en-AU')}`;
  $('overlayBest').hidden = false;
}
resize();
resetStreet();
updateHud();
requestAnimationFrame(frame);
