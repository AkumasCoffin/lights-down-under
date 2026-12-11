// Summer Christmas Dash: an elf in boardies runs across hot rooftops at sunset, collecting bulbs.
// Tap or Space to jump, hold to jump higher, tap again in the air for a second jump.
import { setUpPage, readBest, saveBest, REDUCED } from './games-common.js';

setUpPage();
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const stage = $('stage');

// ---------- Tuning ----------
const H = 360; // the world is 360 units tall; its width follows the screen
const GRAVITY = 1100;
const JUMP = 400; // a tap: about 73 high, 0.73s in the air
const JUMP2 = 340;
const HOLD_TIME = 0.22; // held: about 110 high
const COYOTE = 0.09; // a moment's grace to jump after running off a roof
const START_SPEED = 250;
const MAX_SPEED = 560;
const BULB_COLOURS = ['#ff4d57', '#ffb547', '#3fd46a', '#5fb8ff', '#ff7bd5'];
const WALLS = ['#e9d8b8', '#c9d6e3', '#e6c3b3', '#cfe0c9', '#f0e2c0', '#d9cbe6'];

let W = 640;
let scale = 1;
function resize() {
  const r = stage.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  scale = canvas.height / H;
  W = canvas.width / scale;
  if (state !== 'running') draw();
}

// ---------- State ----------
let state = 'ready'; // ready | running | paused | over
let cam; let speed; let time; let elf; let roofs; let things; let bulbs; let sparks; let bulbCount; let held; let shake;
const rand = (a, b) => a + Math.random() * (b - a);
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// Where the elf runs, across the screen: further left on narrow screens, to see more of what's coming.
const elfAt = () => (W < 520 ? 0.16 : 0.22);
const elfX = () => cam + W * elfAt();

function reset() {
  cam = 0; speed = START_SPEED; time = 0; bulbCount = 0; held = false; shake = 0;
  elf = { y: 260, vy: 0, onGround: true, jumps: 0, holdT: 0, lastGround: 0, prevY: 260 };
  roofs = [{ x: -200, w: 980, top: 260, style: 0, wall: WALLS[0] }];
  things = [];
  bulbs = [];
  sparks = [];
  // A first row of bulbs to show what to collect.
  for (let i = 0; i < 5; i++) bulbs.push({ x: 420 + i * 34, y: 260 - 40, c: BULB_COLOURS[i % 5], taken: false });
  extend();
}

/** Keep building rooftops ahead of the elf. */
function extend() {
  while (roofs.at(-1).x + roofs.at(-1).w < cam + W + 500) {
    const prev = roofs.at(-1);
    const level = Math.min(1, time / 90);
    const gap = rand(46, Math.min(70 + speed * 0.4, 230));
    let top = prev.top + rand(-55, 50);
    top = Math.max(205, Math.min(300, top));
    if (top < prev.top - 52) top = prev.top - 52; // never too high to reach
    const roof = { x: prev.x + prev.w + gap, w: rand(300, 720 - level * 220), top, style: Math.random() < 0.5 ? 0 : 1, wall: WALLS[Math.floor(Math.random() * WALLS.length)] };
    roofs.push(roof);
    // Bulbs in an arc over the gap, following a jump.
    const midX = prev.x + prev.w + gap / 2;
    const peak = Math.min(prev.top, top) - 58;
    for (let i = -2; i <= 2; i++) bulbs.push({ x: midX + i * 26, y: peak + Math.abs(i) * Math.abs(i) * 7, c: BULB_COLOURS[(i + 2) % 5], taken: false });
    // Things on the roof, and bulbs between them.
    const chance = 0.3 + level * 0.4;
    for (let x = roof.x + 140; x < roof.x + roof.w - 110; x += rand(230, 330)) {
      if (Math.random() < chance) {
        const r = Math.random();
        if (r < 0.4) things.push({ type: 'possum', x, roof, dir: -1, w: 34, h: 20 });
        else if (r < 0.72) things.push({ type: 'sprinkler', x, roof, phase: rand(0, 2.4) });
        else things.push({ type: 'hat', x: x + 140, baseY: roof.top - rand(66, 84), phase: rand(0, 6), spin: 0 });
      } else {
        // Some rows to run through, some up at hop height.
        const high = Math.random() < 0.45;
        for (let i = 0; i < 4; i++) {
          const arc = high ? Math.sin(((i + 0.5) / 4) * Math.PI) * 14 : 0;
          bulbs.push({ x: x - 50 + i * 30, y: roof.top - (high ? 56 + arc : 30), c: BULB_COLOURS[(i + roofs.length) % 5], taken: false });
        }
      }
    }
  }
  // Forget what's well behind.
  roofs = roofs.filter((r) => r.x + r.w > cam - 300);
  things = things.filter((t) => t.x > cam - 300);
  bulbs = bulbs.filter((b) => b.x > cam - 300 && !b.gone);
}

// ---------- Controls ----------
function press() {
  if (state !== 'running') return;
  held = true;
  const grounded = elf.onGround || time - elf.lastGround < COYOTE;
  if (grounded && elf.jumps === 0) { elf.vy = -JUMP; elf.onGround = false; elf.jumps = 1; elf.holdT = 0; }
  else if (elf.jumps < 2) { elf.vy = -JUMP2; elf.onGround = false; elf.jumps = 2; elf.holdT = 0; puff(elfX(), elf.y); }
}
function release() { held = false; }

stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, .dash-overlay:not([hidden])')) return;
  e.preventDefault();
  press();
});
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
addEventListener('keydown', (e) => {
  if (e.repeat) { if (['Space', 'ArrowUp', 'KeyW'].includes(e.code) && state === 'running') e.preventDefault(); return; }
  if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) {
    if (state === 'running') { e.preventDefault(); press(); }
    else if ((state === 'ready' || state === 'over') && !e.target.closest('button, a, input')) { e.preventDefault(); start(); }
  } else if ((e.code === 'KeyP' || e.code === 'Escape') && state === 'running') pause();
});
addEventListener('keyup', (e) => { if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) release(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'running') pause(); });

$('startBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('pauseBtn').addEventListener('click', () => (state === 'running' ? pause() : state === 'paused' ? resume() : null));
$('resumeBtn').addEventListener('click', resume);
$('copyBtn').addEventListener('click', async () => {
  const text = `I scored ${scoreNow().toLocaleString('en-AU')} in Summer Christmas Dash on Lights Down Under! ${location.origin}/games/dash`;
  try { await navigator.clipboard.writeText(text); $('copyBtn').textContent = 'Copied!'; } catch { $('copyBtn').textContent = 'Couldn’t copy'; }
});

let best = readBest('dash-best', 0);
$('best').textContent = best.toLocaleString('en-AU');

function start() {
  reset();
  state = 'running';
  for (const id of ['startPanel', 'overPanel', 'pausePanel']) $(id).hidden = true;
  $('copyBtn').textContent = 'Copy my score';
  canvas.focus?.();
  last = null;
  requestAnimationFrame(loop);
}
function pause() { state = 'paused'; held = false; $('pausePanel').hidden = false; $('resumeBtn').focus(); }
function resume() { if (state !== 'paused') return; state = 'running'; $('pausePanel').hidden = true; last = null; requestAnimationFrame(loop); }

const REASONS = {
  fell: 'Fell between the houses!', wall: 'Bonk! Ran into the side of a house.', possum: 'Tripped over a possum!',
  sprinkler: 'Soaked by a sprinkler!', hat: 'A Santa hat blew into his face!',
};
function gameOver(reason) {
  state = 'over';
  held = false;
  shake = REDUCED ? 0 : 8;
  const score = scoreNow();
  const isBest = score > best;
  if (isBest) { best = score; saveBest('dash-best', best); $('best').textContent = best.toLocaleString('en-AU'); }
  $('overReason').textContent = REASONS[reason];
  $('overScore').textContent = `${score.toLocaleString('en-AU')} points`;
  $('overDetail').textContent = `${Math.floor(cam / 10).toLocaleString('en-AU')} metres and ${bulbCount} ${bulbCount === 1 ? 'bulb' : 'bulbs'}. ${isBest ? 'A new best!' : `Your best: ${best.toLocaleString('en-AU')}.`}`;
  draw();
  setTimeout(() => { $('overPanel').hidden = false; $('againBtn').focus(); }, 450);
}
const scoreNow = () => Math.floor(cam / 10) + bulbCount * 10;

// ---------- The game loop ----------
let last = null;
function loop(now) {
  if (state !== 'running') return;
  const dt = last === null ? 0 : Math.min(1 / 30, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  if (state === 'running') requestAnimationFrame(loop);
}

const overlap = (a, b) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;

function update(dt) {
  time += dt;
  speed = Math.min(MAX_SPEED, START_SPEED + time * 5);
  cam += speed * dt;
  extend();

  // The elf: gravity, a softer pull while the jump is held, and landing on roofs.
  elf.prevY = elf.y;
  let g = GRAVITY;
  if (held && elf.vy < 0 && elf.holdT < HOLD_TIME) { g *= 0.5; elf.holdT += dt; }
  elf.vy += g * dt;
  elf.y += elf.vy * dt;
  const x = elfX();
  const roof = roofs.find((r) => x + 8 > r.x && x - 8 < r.x + r.w);
  if (roof && elf.vy >= 0 && elf.prevY <= roof.top + 3 && elf.y >= roof.top) {
    elf.y = roof.top; elf.vy = 0; elf.onGround = true; elf.jumps = 0; elf.lastGround = time;
  } else if (elf.onGround && (!roof || elf.y < roof.top - 1)) {
    elf.onGround = false; // ran off the edge
  }
  if (elf.onGround) elf.lastGround = time;
  // Running into the side of a higher roof.
  const ahead = roofs.find((r) => x + 10 > r.x && x + 10 < r.x + 30);
  if (ahead && elf.y > ahead.top + 8 && !elf.onGround) { gameOver('wall'); return; }
  if (elf.y > H + 60) { gameOver('fell'); return; }

  const body = { x1: x - 9, x2: x + 9, y1: elf.y - 40, y2: elf.y - 2 };
  for (const t of things) {
    if (t.type === 'possum') {
      t.x += t.dir * 34 * dt;
      if (t.x < t.roof.x + 20 || t.x > t.roof.x + t.roof.w - 20) t.dir *= -1;
      if (overlap(body, { x1: t.x - 14, x2: t.x + 14, y1: t.roof.top - 17, y2: t.roof.top })) { gameOver('possum'); return; }
    } else if (t.type === 'sprinkler') {
      t.on = (time + t.phase) % 2.4 < 1.15;
      if (t.on && overlap(body, { x1: t.x - 22, x2: t.x + 22, y1: t.roof.top - 52, y2: t.roof.top - 6 })) { gameOver('sprinkler'); return; }
    } else if (t.type === 'hat') {
      t.x -= 60 * dt;
      t.y = t.baseY + Math.sin(time * 3 + t.phase) * 14;
      t.spin += dt * 4;
      if (overlap(body, { x1: t.x - 12, x2: t.x + 12, y1: t.y - 10, y2: t.y + 8 })) { gameOver('hat'); return; }
    }
  }
  for (const b of bulbs) {
    if (b.taken) { b.t += dt; if (b.t > 0.4) b.gone = true; continue; }
    if (Math.abs(b.x - x) < 16 && Math.abs(b.y - (elf.y - 22)) < 24) {
      b.taken = true; b.t = 0; bulbCount++;
      for (let i = 0; i < 6; i++) sparks.push({ x: b.x, y: b.y, vx: rand(-90, 90), vy: rand(-140, -20), life: 0.5, c: b.c });
    }
  }
  for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 300 * dt; s.life -= dt; }
  sparks = sparks.filter((s) => s.life > 0);

  const sc = scoreNow().toLocaleString('en-AU');
  if ($('score').textContent !== sc) $('score').textContent = sc;
  if ($('bulbs').textContent !== String(bulbCount)) $('bulbs').textContent = String(bulbCount);
}

function puff(x, y) {
  for (let i = 0; i < 5; i++) sparks.push({ x, y: y - 2, vx: rand(-60, 60), vy: rand(-30, 10), life: 0.35, c: '#ffffff' });
}

// ---------- Drawing ----------
const mix = (a, b, t) => {
  const pa = a.match(/\w\w/g).map((v) => parseInt(v, 16));
  const pb = b.match(/\w\w/g).map((v) => parseInt(v, 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
};

function draw() {
  if (!cam && cam !== 0) reset();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const sx = shake ? rand(-shake, shake) : 0;
  if (shake) shake *= 0.8;
  ctx.setTransform(scale, 0, 0, scale, sx * scale, 0);
  const dusk = Math.min(1, cam / 9000); // sunset to night as he runs

  // Sky, sun, stars
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, mix('#ff8a4c', '#0b1a2a', dusk));
  sky.addColorStop(1, mix('#ffd27a', '#1d3c63', dusk));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  if (dusk > 0.45) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(1, (dusk - 0.45) * 2)})`;
    for (let i = 0; i < 40; i++) ctx.fillRect(hash(i) * W, hash(i + 99) * H * 0.5, 1.4, 1.4);
  }
  ctx.fillStyle = mix('#fff1b8', '#fff8e0', dusk);
  ctx.globalAlpha = 1 - dusk * 0.6;
  ctx.beginPath();
  ctx.arc(W * 0.72, 110 + dusk * 260, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Far hills and gum trees
  ctx.fillStyle = mix('#c46a4a', '#14233a', dusk);
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W + 10; x += 10) {
    const wx = x + cam * 0.12;
    ctx.lineTo(x, 200 + Math.sin(wx / 160) * 16 + Math.sin(wx / 57) * 6);
  }
  ctx.lineTo(W, H);
  ctx.fill();
  for (let i = Math.floor((cam * 0.12) / 140) - 1; i < (cam * 0.12 + W) / 140 + 1; i++) {
    if (hash(i) < 0.45) continue;
    const tx = i * 140 + hash(i + 7) * 60 - cam * 0.12;
    const ty = 200 + Math.sin((tx + cam * 0.12) / 160) * 16;
    ctx.fillRect(tx - 2, ty - 40, 4, 42);
    ctx.beginPath(); ctx.ellipse(tx, ty - 46, 20, 13, 0, 0, Math.PI * 2); ctx.ellipse(tx + 12, ty - 36, 14, 9, 0, 0, Math.PI * 2); ctx.fill();
  }

  // The suburb behind: houses whose lights come on as night falls
  const mid = mix('#9a5a4a', '#101d30', dusk);
  for (let i = Math.floor((cam * 0.4) / 110) - 1; i < (cam * 0.4 + W) / 110 + 1; i++) {
    const hx = i * 110 - cam * 0.4;
    const hw = 70 + hash(i) * 30;
    const top = 222 - hash(i + 3) * 26;
    ctx.fillStyle = mid;
    ctx.beginPath(); ctx.moveTo(hx - 6, top); ctx.lineTo(hx + hw / 2, top - 22); ctx.lineTo(hx + hw + 6, top); ctx.closePath(); ctx.fill();
    ctx.fillRect(hx, top, hw, H - top);
    if (dusk > 0.3) {
      ctx.fillStyle = `rgba(255,210,122,${Math.min(0.85, (dusk - 0.3) * 2)})`;
      ctx.fillRect(hx + 12, top + 14, 12, 10);
      if (hash(i + 5) > 0.4) ctx.fillRect(hx + hw - 24, top + 14, 12, 10);
    }
    if (dusk > 0.4 && hash(i + 11) > 0.35) {
      for (let k = 0; k <= 6; k++) {
        const on = 0.5 + 0.5 * Math.sin(time * 4 + k + i);
        ctx.fillStyle = BULB_COLOURS[(k + i) % 5];
        ctx.globalAlpha = Math.min(1, (dusk - 0.4) * 2.5) * (0.6 + on * 0.4);
        ctx.beginPath(); ctx.arc(hx - 4 + (k / 6) * (hw + 8), top + 1 + Math.sin((k / 6) * Math.PI) * 3, 1.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  // The rooftops he runs on
  for (const r of roofs) {
    const x0 = r.x - cam;
    if (x0 > W || x0 + r.w < 0) continue;
    ctx.fillStyle = r.wall;
    ctx.fillRect(x0 + 6, r.top + 14, r.w - 12, H - r.top);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(x0 + 6, r.top + 14, r.w - 12, H - r.top);
    // Windows, lit at night
    for (let wx = x0 + 40; wx < x0 + r.w - 60; wx += 120) {
      ctx.fillStyle = dusk > 0.35 ? '#ffd27a' : '#a9c4dd';
      ctx.fillRect(wx, r.top + 40, 34, 28);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(wx, r.top + 40, 34, 28);
    }
    // The roof: corrugated iron or terracotta tiles
    ctx.fillStyle = r.style ? '#c8643c' : '#9aa5b1';
    ctx.fillRect(x0, r.top, r.w, 14);
    ctx.fillStyle = r.style ? '#a84e2c' : '#7d8793';
    if (r.style) for (let k = 0; k < r.w; k += 14) ctx.fillRect(x0 + k, r.top + 6, 12, 2);
    else for (let k = 0; k < r.w; k += 7) ctx.fillRect(x0 + k, r.top, 2, 14);
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(x0 - 2, r.top + 13, r.w + 4, 3);
    // A string of lights along the gutter, brighter as it gets dark
    for (let k = 10; k < r.w - 5; k += 22) {
      const c = BULB_COLOURS[Math.floor((r.x + k) / 22) % 5];
      ctx.fillStyle = c;
      ctx.globalAlpha = 0.5 + dusk * 0.5;
      if (dusk > 0.3) { ctx.shadowColor = c; ctx.shadowBlur = 6 * dusk; }
      ctx.beginPath(); ctx.arc(x0 + k, r.top + 20, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
  }

  // Bulbs to collect
  for (const b of bulbs) {
    const bx = b.x - cam;
    if (bx < -20 || bx > W + 20) continue;
    const by = b.y + Math.sin(time * 4 + b.x) * 3 - (b.taken ? b.t * 60 : 0);
    ctx.globalAlpha = b.taken ? Math.max(0, 1 - b.t / 0.4) : 1;
    ctx.shadowColor = b.c; ctx.shadowBlur = 10;
    ctx.fillStyle = b.c;
    ctx.beginPath(); ctx.ellipse(bx, by + 2, 5.5, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(bx - 3, by - 8, 6, 4);
    ctx.globalAlpha = 1;
  }

  // Possums, sprinklers and hats
  for (const t of things) {
    const tx = t.x - cam;
    if (tx < -60 || tx > W + 60) continue;
    if (t.type === 'possum') drawPossum(tx, t.roof.top, t.dir);
    else if (t.type === 'sprinkler') drawSprinkler(tx, t.roof.top, t.on);
    else drawHat(tx, t.y, t.spin);
  }

  drawElf(W * elfAt(), elf.y);

  for (const s of sparks) {
    ctx.globalAlpha = Math.max(0, s.life * 2);
    ctx.fillStyle = s.c;
    ctx.fillRect(s.x - cam - 1.5, s.y - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;
}

function drawPossum(x, y, dir) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(-dir, 1);
  ctx.strokeStyle = '#3a3a40'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(12, -8); ctx.quadraticCurveTo(26, -10, 24, -22); ctx.stroke();
  ctx.fillStyle = '#7d7f88';
  ctx.beginPath(); ctx.ellipse(0, -9, 15, 8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-14, -12, 7, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a5c64';
  ctx.beginPath(); ctx.ellipse(-15, -19, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff4b0';
  ctx.beginPath(); ctx.arc(-17, -13, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2a1d12';
  ctx.beginPath(); ctx.arc(-21, -11, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawSprinkler(x, y, on) {
  ctx.fillStyle = '#2f6fb0';
  ctx.fillRect(x - 6, y - 8, 12, 8);
  ctx.fillStyle = '#ffcf5a';
  ctx.fillRect(x - 2, y - 13, 4, 6);
  ctx.fillStyle = on ? 'rgba(150,210,255,0.9)' : 'rgba(150,210,255,0.35)';
  const n = on ? 14 : 3;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + ((i / (n - 1 || 1)) - 0.5) * 1.6;
    const r = on ? 22 + ((time * 120 + i * 13) % 30) : 8;
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.7, y - 12 + Math.sin(a) * r, on ? 2.2 : 1.6, 0, Math.PI * 2); ctx.fill();
  }
}

function drawHat(x, y, spin) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(spin) * 0.5);
  ctx.fillStyle = '#e23c45';
  ctx.beginPath(); ctx.moveTo(-12, 6); ctx.quadraticCurveTo(-2, -16, 14, -8); ctx.lineTo(12, 6); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(-14, 4, 28, 6);
  ctx.beginPath(); ctx.arc(15, -8, 4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawElf(x, y) {
  const running = elf.onGround && state === 'running';
  const t = running ? cam * 0.055 : 0;
  const swing = Math.sin(t) * 9;
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  // Legs and thongs
  ctx.strokeStyle = '#f6d2b5'; ctx.lineWidth = 4.5;
  const legs = elf.onGround ? [[swing, 0], [-swing, 0]] : [[6, -4], [-4, -2]];
  for (const [dx, dy] of legs) {
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(dx, -2 + dy); ctx.stroke();
    ctx.fillStyle = '#2f6fb0'; ctx.fillRect(dx - 4, -2 + dy, 9, 2.5);
  }
  // Board shorts with hibiscus spots
  ctx.fillStyle = '#2f6fb0';
  ctx.beginPath(); ctx.moveTo(-8, -26); ctx.lineTo(8, -26); ctx.lineTo(9, -13); ctx.lineTo(-9, -13); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffcf5a';
  for (const [dx, dy] of [[-4, -22], [4, -18], [-1, -16]]) { ctx.beginPath(); ctx.arc(dx, dy, 1.5, 0, Math.PI * 2); ctx.fill(); }
  // Singlet and arms
  ctx.fillStyle = '#2fa84f';
  ctx.fillRect(-7, -38, 14, 13);
  ctx.strokeStyle = '#f6d2b5'; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.moveTo(-6, -35); ctx.lineTo(-10 - swing * 0.4, -25); ctx.moveTo(6, -35); ctx.lineTo(10 + swing * 0.4, -26); ctx.stroke();
  // Head, ears, face
  ctx.fillStyle = '#f6d2b5';
  ctx.beginPath(); ctx.arc(0, -46, 8, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-7, -47); ctx.lineTo(-12, -51); ctx.lineTo(-7, -44); ctx.fill();
  ctx.beginPath(); ctx.moveTo(7, -47); ctx.lineTo(12, -51); ctx.lineTo(7, -44); ctx.fill();
  ctx.fillStyle = '#1d140c';
  ctx.beginPath(); ctx.arc(3, -47, 1.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a3a2a'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(2, -44, 3, 0.2, Math.PI - 0.6); ctx.stroke();
  ctx.fillStyle = '#f29a9a';
  ctx.beginPath(); ctx.arc(5.5, -44, 1.5, 0, Math.PI * 2); ctx.fill();
  // Santa hat, flapping back in the wind
  const flap = running ? Math.sin(t * 0.5) * 2 : -3;
  ctx.fillStyle = '#e23c45';
  ctx.beginPath(); ctx.moveTo(-8, -52); ctx.quadraticCurveTo(-4, -64, -18, -60 + flap); ctx.lineTo(-17, -57 + flap); ctx.quadraticCurveTo(0, -60, 8, -52); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(-9, -54, 18, 4);
  ctx.beginPath(); ctx.arc(-19, -58 + flap, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

new ResizeObserver(resize).observe(stage);
reset();
resize();
