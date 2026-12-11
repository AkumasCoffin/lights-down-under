// Santa's Fire Truck Run: Santa rides the back of the fire truck through town, throwing lollies to the
// kids on the kerbs. Drag towards a kid and let go to throw; the dotted arc shows where it'll land.
import { setUpPage, readBest, saveBest, REDUCED } from './games-common.js';
import { loadSounds, play, music, soundButtons } from './game-audio.js';

setUpPage();
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const stage = $('stage');

// ---------- Sounds (public/sounds/fire, made by scripts/make-sounds.js) ----------
const SOUNDS = {
  siren: { volume: 0.35 }, throw: { volume: 0.4, vary: 0.06 }, empty: { volume: 0.4, gap: 0.3 },
  catch: { volume: 0.55 }, streak: { volume: 0.5 }, scramble: { volume: 0.45, vary: 0.06 },
  miss: { volume: 0.35, vary: 0.1 }, tooHard: { volume: 0.6 }, magpie: { volume: 0.5 }, filmer: { volume: 0.65 },
  sputter: { volume: 0.45 }, crash: { volume: 0.7 }, finishGood: { volume: 0.6 }, finishNone: { volume: 0.55 },
};
loadSounds(Object.fromEntries(Object.entries(SOUNDS).map(([name, s]) => [name, { url: `/sounds/fire/${name}.mp3`, ...s }])));
soundButtons($('sfxBtn'), $('musicBtn'));

// ---------- The towns ----------
// farFrom: how far down the street kids start turning up on the far kerb; farShare: how many end up there.
const TOWNS = [
  {
    name: 'Dusty Creek', theme: 'country', speed: 70, length: 4300, gap: [95, 165], farFrom: 0.5, farShare: 0.3, signs: 0.06, magpies: 0,
    blurb: 'A country town main street at sunset. The kids are all on this side of the road, to start with.',
  },
  {
    name: 'Seagull Bay', theme: 'beach', speed: 82, length: 5600, gap: [80, 140], farFrom: 0.25, farShare: 0.45, signs: 0.12, magpies: 1100,
    blurb: 'Down the beach road. Kids on both sides soon enough, and watch the magpies: they’ll nick lollies right out of the air.',
  },
  {
    name: 'The Big City Parade', theme: 'city', speed: 80, length: 6400, gap: [88, 150], families: 0.22, pairs: 0.08, farFrom: 0, farShare: 0.5, signs: 0.18, magpies: 800,
    blurb: 'The Christmas parade through the city at night. Crowds on both sides from the start.',
  },
];

// ---------- The world ----------
// Looking down on the street, tilted a little so you see the truck's roof and its side.
// x runs along the street; z goes across it, from the near kerb (0, bottom) to the far kerb (1, top).
const H = 360;
const groundY = (z) => 292 - z * 196;
const sizeAt = (z) => 1 - z * 0.08;
const zAt = (y) => (292 - y) / 196; // the other way: a height on screen back to across the street
const NEAR_Z = 0.03;
const FAR_Z = 0.96;
const LANE_Z = 0.5;
const T_FLIGHT = 0.72; // seconds a throw is in the air
const G = 420;
const THROW_H = 50; // Santa's hand, above the road
const COLOURS = ['#e23c45', '#2f6fb0', '#2fa84f', '#ffb547', '#b05fd0', '#ff7bd5', '#22b3b0'];
// What the kids shout.
const LINES = {
  wait: ['Over here!', 'Santa! Santa!', 'Oi, Santa!', 'Chuck us one!', 'Me! Me! Me!', 'G’day Santa!', 'Merry Chrissy!',
    'Where’s Rudolph?', 'Is that a real fire truck?', 'Hit the siren!', 'I’ve been good, I promise!', 'Throw us a Freddo!',
    'Got any Redskins?', 'Over here, mate!', 'Santa, it’s me!', 'Yew, fire truck!', 'Mum, it’s Santa!', 'Do the hose!'],
  sign: ['Read me sign!', 'Lollies please!', 'Look, a sign!', 'I made this meself!'],
  beach: ['Chuck it here, Santa!', 'Aren’t ya hot in that suit?', 'Watch the magpies!', 'Santa, go for a swim!'],
  city: ['Over here, over here!', 'Best parade ever!', 'Santa! Up here!', 'Can ya see me?'],
  happy: ['Thanks Santa!', 'Ripper!', 'You beauty!', 'Too easy!', 'Bonza!', 'Mum, I got one!', 'Best day ever!',
    'Legend!', 'Good on ya, Santa!', 'Yew!', 'Sweet as!', 'Caught it!', 'Snags and lollies, best Christmas!', 'Mint!'],
  scramble: ['Mine!', 'Oi, that’s mine!', 'Dibs!', 'Five second rule!', 'Got it… mostly!', 'Gerroff, it’s mine!'],
  sad: ['Aww, fair go!', 'Santa, ya missed me!', 'Not fair!', 'Over here next time!', 'Mum, he didn’t see me!', 'Strewth…', 'Aww, mate…'],
  parent: ['Good catch, mate!', 'Say thanks to Santa!', 'Share them with your sister!', 'Merry Christmas, Santa!',
    'Not before tea, mind!', 'Onya, champ!', 'Did ya get that on video?', 'Who wants a snag after?'],
  parentWait: ['Wave to Santa, kids!', 'Over here, Santa!', 'Merry Christmas, fellas!', 'Give us a toot!', 'Sunscreen on, you lot!'],
  fire: ['Is that shop on fire?!', 'Go the firies!', 'Mum, look! More fire trucks!', 'Whoa, look at the smoke!', 'Firies are legends!'],
  firie: ['Oi! Back it up, mate!', 'Mate. Back. Up.', 'Step back, it’s not a movie!', 'Behind the truck, mate!', 'Oi! Get back!'],
  filmer: ['Just gettin’ some footage!', 'This is goin’ straight on Facebook!', 'Alright, alright…', 'It’s for the group chat!', 'I’m not even that close!'],
  knocked: ['Ow! Santa!', 'Oof!', 'Steady on, Santa!', 'Right in the noggin!', 'Owww…'],
  parentKnock: ['Oi! Careful, Santa!', 'Easy, mate!', 'Not so hard!'],
  filmerDown: ['Me phone!', 'Ow! I was filmin’ that!', 'Did anyone get that?!'],
  firieTold: ['Told ya to back up!', 'That’s karma, mate.', 'Should’ve listened!'],
  crash: ['Did ya see that?!', 'The chopper crashed!', 'Strewth, the chopper!', 'Is the pilot okay?', 'Best parade EVER!', 'Mum! The helicopter!'],
  pilot: ['He’s right, he’s waving!', 'The pilot’s okay!', 'Phew!', 'Good on ya, mate!'],
  magpie: ['Flamin’ magpies!', 'Oi, give it back!', 'Bloomin’ magpie!', 'That bird nicked it!'],
};
const SKIN = ['#f6d2b5', '#e9b48f', '#c98d64', '#8d5a3b', '#f1c7a0'];
const HAIR = ['#3a2414', '#f0d27a', '#8a4b2a', '#1d140c', '#c9772e'];

let W = 640;
let scale = 1;
function resize() {
  const r = canvas.getBoundingClientRect(); // on phones the game can sit inside a bigger stage
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  scale = canvas.height / H;
  W = canvas.width / scale;
  if (hover && touchAim) hover = clampAim(hover);
  if (state !== 'running') draw();
}

// ---------- State ----------
let state = 'ready'; // ready | running | paused | over
let town = 0;
let truckX; let cam; let time; let kids; let folks = []; let lollies; let landed; let magpies; let pops;
let score; let streak; let bags; let served; let missed; let total;
let aim = null; // while pressed: { sx, sy } where the pointer is, in world units on screen
let hover = null; // a mouse over the game (not pressed): where a click would throw
let lastThrow = -1;
let heli = { t: null, shouted: 0 };
let speedNow = TOWNS[0].speed; // the truck's speed right now (it slows past the fire)
const camFor = (x) => x - W * (W < 520 ? 0.06 : 0.25);
const rand = (a, b) => a + Math.random() * (b - a);
const pickOf = (list) => list[Math.floor(Math.random() * list.length)];
const say = (k, kind, secs = 1.6) => { k.say = pickOf(LINES[kind]); k.sayT = secs; };
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

const best = readBest('fire-best', {});
// Open once the town before has a star, and always once you've played it yourself.
const unlocked = (i) => i === 0 || Boolean(best[i]) || (best[i - 1]?.stars || 0) > 0;

function setUp(i) {
  town = i;
  const T = TOWNS[town];
  truckX = 0;
  cam = camFor(truckX);
  time = 0; score = 0; streak = 0; served = 0; missed = 0;
  lollies = []; landed = []; pops = []; magpies = [];
  lastThrow = -1; // the clock restarts each run, so the throw cooldown must too
  heli = { t: null, shouted: 0 };
  fireSeen = null; fireShouted = false;
  speedNow = TOWNS[town].speed;
  aim = null; hover = touchAim ? homeAim() : null; aimPointer = null; charge = null; filmer = null;
  // Line the street with kids: the near kerb first, the far kerb filling in further along.
  kids = [];
  folks = [];
  for (let x = 380; x < T.length; x += rand(...T.gap)) {
    const progress = x / T.length;
    const farChance = progress < T.farFrom ? 0 : T.farShare * Math.min(1, (progress - T.farFrom) / 0.25 + 0.4);
    let far = Math.random() < farChance;
    if (T.theme === 'beach' && x > FIRE_X - 230 && x < FIRE_X + 470) far = false; // the fire's over there
    // About a third of the time, a family out together: a grown-up or two and a few kids.
    if (Math.random() < (T.families ?? 0.34)) { x = addFamily(x, far); continue; }
    kids.push(makeKid(x, far));
    // Every so often a pair, one on each side.
    if (progress > T.farFrom + 0.1 && Math.random() < (T.pairs ?? 0.18)) kids.push(makeKid(x + rand(-10, 10), !far));
  }
  total = kids.length;
  bags = Math.ceil(total * 1.35);
  renderLevels();
  updateHud();
  draw();
}

/** A family on the kerb: 2 or 3 kids standing together, with a mum, dad or nan beside them. Returns where it ends. */
function addFamily(x, far) {
  const hair = pickOf(HAIR);
  const skin = pickOf(SKIN);
  const n = Math.random() < 0.55 ? 2 : 3;
  const family = { cheer: 0 };
  const grownUps = Math.random() < 0.35 ? 2 : 1;
  let at = x;
  if (grownUps === 2) { folks.push(makeGrownUp(at, far, skin, family)); at += 22; }
  for (let i = 0; i < n; i++) {
    const k = makeKid(at, far);
    k.family = family;
    if (Math.random() < 0.7) { k.hair = hair; k.skin = skin; }
    k.tall = rand(0.8, 1.02);
    kids.push(k);
    at += rand(17, 22);
  }
  folks.push(makeGrownUp(at + 4, far, skin, family));
  return at + 30;
}

const GROWN_UP_TOPS = ['#2f6fb0', '#1f7a3a', '#e8e8e8', '#7a3b8a', '#d9822b', '#ffd23f', '#2a3a55'];
function makeGrownUp(x, far, skin, family) {
  const r = Math.random();
  return {
    x, z: (far ? FAR_Z + 0.02 : NEAR_Z) + rand(-0.01, 0.01), family, skin: Math.random() < 0.7 ? skin : pickOf(SKIN),
    hair: pickOf(['#3a2414', '#8a4b2a', '#1d140c', '#c9c9c9', '#f0d27a']), top: pickOf(GROWN_UP_TOPS),
    pose: r < 0.25 ? 'chair' : r < 0.45 ? 'phone' : 'stand',
    hat: pickOf([null, null, 'akubra', 'cap', 'santa']), floral: Math.random() < 0.25,
    phase: rand(0, 6), say: '', sayT: 0, tall: rand(0.95, 1.08),
  };
}

function makeKid(x, far) {
  const T = TOWNS[town];
  const r = Math.random();
  const kind = r < T.signs ? 'sign' : r < T.signs + 0.12 ? 'shoulders' : r < T.signs + 0.2 ? 'hat' : 'kid';
  return {
    x, z: (far ? FAR_Z : NEAR_Z) + rand(-0.025, 0.025), kind, state: 'wait', t: 0,
    shirt: pickOf(COLOURS), skin: pickOf(SKIN), hair: pickOf(HAIR), phase: rand(0, 6), tall: rand(0.9, 1.08),
  };
}

// ---------- Throwing ----------
const santaAt = () => ({ x: truckX + SANTA_ON_TRUCK, z: LANE_Z });

/**
 * The throw that lands under the pointer: you drag onto a kid and let go. People point at a kid's
 * middle rather than their feet, so aim a little below. Kids stand still while the truck moves on,
 * so the spot under the pointer now is where that kid still is when the lollies land.
 */
function spotFor(a) {
  return { x: cam + a.sx, z: Math.max(-0.15, Math.min(1.15, (292 - (a.sy + 16)) / 196)) };
}
/** The throw that lands on a spot in the street (a fraction of the way there, for a short one). */
function throwTo(spot, frac = 1) {
  const s = santaAt();
  return { vx: ((spot.x - s.x) * frac) / T_FLIGHT - speedNow, vz: ((spot.z - s.z) * frac) / T_FLIGHT };
}
const throwFor = (a) => throwTo(spotFor(a));

// ---------- Charging a throw ----------
// Hold to charge, let go to throw. The green zone on the bar depends on how far the spot is:
// let go under it and the lollies fall short; over it and they come in too hard.
const POWER_MAX = 1.4;
const POWER_RATE = 1.05; // per second held
const ZONE = 0.12; // half the width of the green zone
const NEAR = 0.07; // the yellow bits either side: close enough to land at their feet
let charge = null; // { from: time } while charging
const powerNow = () => (charge ? Math.min(POWER_MAX, (time - charge.from) * POWER_RATE) : 0);
/** The power a spot needs: more the further it is from Santa. */
function powerFor(spot) {
  const s = santaAt();
  const d = Math.hypot(spot.x - s.x, (spot.z - s.z) * 196);
  return Math.max(0.32, Math.min(1.08, 0.22 + d / 480));
}
/** Let go: throw at the target with whatever's charged. */
function release(target) {
  if (!charge) return;
  const power = powerNow();
  charge = null;
  if (!target) return;
  const spot = spotFor(target);
  const need = powerFor(spot);
  const diff = power - need;
  if (diff < -(ZONE + NEAR)) throwLollies(throwTo(spot, Math.max(0.12, power / need)), 'short');
  else if (diff > ZONE + NEAR) throwLollies(throwTo(spot, 1.04), 'hard');
  else if (Math.abs(diff) > ZONE) throwLollies(throwTo(spot), 'near'); // lands at their feet: five second rule
  else throwLollies(throwTo(spot));
}
const startCharge = () => {
  if (state !== 'running') return;
  if (bags > 0) charge = { from: time };
  else play('empty');
};

/** Where a throw lands, allowing for the truck's speed (the lollies keep going with it). */
function landing(v) {
  const s = santaAt();
  return { x: s.x + (v.vx + speedNow) * T_FLIGHT, z: s.z + v.vz * T_FLIGHT };
}

function throwLollies(v, how = '') {
  if (state !== 'running' || bags <= 0 || time - lastThrow < 0.22) return;
  if (Math.abs(v.vx) < 8 && Math.abs(v.vz) < 0.05) return;
  lastThrow = time;
  bags--;
  play('throw');
  const s = santaAt();
  lollies.push({ x0: s.x, z0: s.z, vx: v.vx + speedNow, vz: v.vz, vh: (0.5 * G * T_FLIGHT * T_FLIGHT - THROW_H) / T_FLIGHT, t: 0, c: pickOf(COLOURS), spin: rand(0, 6), how });
  updateHud();
}

function lollyAt(l, t) {
  return { x: l.x0 + l.vx * t, z: l.z0 + l.vz * t, h: THROW_H + l.vh * t - 0.5 * G * t * t };
}

/** A lolly comes down: a catch, a scramble, or the gutter. */
/**
 * The kid nearest where a lolly lands, and how near (1 or less is a catch, up to 2.1 a scramble).
 * Kids only stand on the kerbs, so being a bit long or short across the street is forgiven
 * far more than being early or late along it.
 */
function nearestKid(p) {
  let bestKid = null;
  let bestD = Infinity;
  for (const k of kids) {
    if (k.state !== 'wait') continue;
    if ((k.z > LANE_Z) !== (p.z > LANE_Z)) continue; // the other side of the truck
    const d = Math.hypot((p.x - k.x) / 26, (p.z - k.z) / 0.2);
    if (d < bestD) { bestD = d; bestKid = k; }
  }
  return { bestKid, bestD };
}

function land(l) {
  const p = lollyAt(l, T_FLIGHT);
  const { bestKid, bestD } = nearestKid(p);
  const sx = p.x;
  // Pegging the bloke filming the fire too hard is the one time it pays
  if (l.how === 'hard' && filmer && !filmer.down && Math.abs(p.x - filmer.x) < 20 && Math.abs(p.z - filmer.z) < 0.2) {
    score += 300;
    filmer.down = time;
    play('filmer');
    pops.push({ x: filmer.x, z: filmer.z, h: 70, text: 'Got the filmer! +300', t: 0, good: true });
    landed.push({ x: sx, z: p.z, c: l.c, t: 0 });
    updateHud();
    return;
  }
  if (l.how === 'hard' && bestKid && bestD <= 1) {
    streak = 0;
    play('tooHard');
    score = Math.max(0, score - 50);
    bestKid.state = 'knocked'; bestKid.t = 0; say(bestKid, 'knocked', 1.8);
    if (bestKid.family) {
      const parent = folks.find((f) => f.family === bestKid.family);
      if (parent) say(parent, 'parentKnock', 1.8);
    }
    pops.push({ x: bestKid.x, z: bestKid.z, text: 'Too hard! −50', t: 0, good: false });
    landed.push({ x: sx, z: p.z, c: l.c, t: 0 });
    updateHud();
    return;
  }
  if (bestKid && bestD <= 1 && l.how !== 'near') {
    streak++;
    const mult = Math.min(5, 1 + Math.floor(streak / 3));
    // Each catch in a run is a little higher, and the multiplier going up gets its own chime
    play('catch', { rate: 1 + Math.min(streak - 1, 12) * 0.035 });
    if (streak % 3 === 0 && streak <= 12) play('streak');
    const pts = 100 * mult * (bestKid.kind === 'sign' ? 2 : 1);
    score += pts;
    served++;
    bestKid.state = 'happy'; bestKid.t = 0; say(bestKid, 'happy');
    if (bestKid.family) {
      bestKid.family.cheer = 1.5;
      const parent = folks.find((f) => f.family === bestKid.family && f.sayT <= 0);
      if (parent && Math.random() < 0.6) say(parent, 'parent', 1.8);
    }
    pops.push({ x: bestKid.x, z: bestKid.z, text: `+${pts}${mult > 1 ? ` ×${mult}` : ''}`, t: 0, good: true });
  } else if (bestKid && bestD <= 2.1) {
    streak = 0;
    play('scramble');
    score += 40;
    served++;
    bestKid.state = 'scramble'; bestKid.t = 0; say(bestKid, 'scramble', 1.3);
    pops.push({ x: bestKid.x, z: bestKid.z, text: '+40', t: 0, good: true });
    landed.push({ x: sx, z: p.z, c: l.c, t: 0, gone: true });
  } else {
    streak = 0;
    play('miss');
    landed.push({ x: sx, z: Math.max(-0.05, Math.min(1.05, p.z)), c: l.c, t: 0 });
    pops.push({ x: sx, z: p.z, text: l.how === 'short' ? 'Too short!' : p.z > 0.12 && p.z < 0.88 ? 'In the gutter!' : 'Missed!', t: 0, good: false });
  }
  updateHud();
}

// ---------- Controls: drag towards the kids and let go ----------
function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
}
// Mouse: point at a kid, hold the button (or Space) to charge, let go to throw.
// Touch: the target stays on screen, and dragging anywhere moves it from where it is (like a
// trackpad), so your finger never covers the kid you're aiming at. Hold Throw to charge, let go to throw.
const onGame = (e) => state === 'running' && !e.target.closest('button, .dash-overlay:not([hidden])');
let aimPointer = null; // which finger (or the mouse) is aiming, so a thumb on Throw can't move it
let drag = null; // a finger moving the target: where it went down, and where the target was then
function clampAim(a) { return { sx: Math.max(0, Math.min(W, a.sx)), sy: Math.max(40, Math.min(H - 8, a.sy)) }; }
const homeAim = () => ({ sx: W * 0.62, sy: groundY(0) - 30 }); // on the near footpath, ahead of the truck
const touchAim = matchMedia('(pointer: coarse)').matches;
stage.addEventListener('pointerdown', (e) => {
  if (!onGame(e) || aimPointer !== null) return;
  e.preventDefault();
  aimPointer = e.pointerId;
  if (e.pointerType === 'mouse') {
    const p = toWorld(e);
    aim = { sx: p.x, sy: p.y };
    startCharge();
  } else {
    drag = { x: e.clientX, y: e.clientY, from: hover || homeAim() };
    aim = drag.from;
  }
  try { stage.setPointerCapture(e.pointerId); } catch { /* keep going without it */ }
});
stage.addEventListener('pointermove', (e) => {
  if (e.pointerId === aimPointer && drag) {
    const k = W / canvas.getBoundingClientRect().width; // screen pixels to game units, one for one
    aim = clampAim({ sx: drag.from.sx + (e.clientX - drag.x) * k, sy: drag.from.sy + (e.clientY - drag.y) * k });
    return;
  }
  const p = toWorld(e);
  if (e.pointerId === aimPointer) aim = { sx: p.x, sy: p.y };
  else if (e.pointerType === 'mouse' && aimPointer === null) hover = { sx: p.x, sy: p.y };
});
stage.addEventListener('pointerup', (e) => {
  if (e.pointerId !== aimPointer) return;
  aimPointer = null;
  if (drag) { hover = aim; aim = null; drag = null; return; } // the target stays where you left it
  const p = toWorld(e);
  const target = { sx: p.x, sy: p.y };
  aim = null;
  hover = target;
  release(target);
});
stage.addEventListener('pointercancel', (e) => {
  if (e.pointerId !== aimPointer) return;
  if (drag) { hover = aim; drag = null; } else charge = null;
  aim = null; aimPointer = null;
});
stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && aimPointer === null) hover = null; });

const throwBtn = $('throwBtn');
let throwPointer = null;
throwBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (throwPointer !== null) return;
  throwPointer = e.pointerId;
  startCharge();
  try { throwBtn.setPointerCapture(e.pointerId); } catch { /* keep going without it */ }
});
const letGoOfThrow = (e) => {
  if (e.pointerId !== throwPointer) return;
  throwPointer = null;
  release(aim || hover);
};
throwBtn.addEventListener('pointerup', letGoOfThrow);
throwBtn.addEventListener('pointercancel', (e) => { if (e.pointerId === throwPointer) { throwPointer = null; charge = null; } });

// Space: hold to charge, let go to throw at the mouse (or wherever you last aimed).
addEventListener('keydown', (e) => {
  if (e.target.closest?.('dialog, input, textarea')) return; // typing in the leaderboard dialog
  if (e.code === 'Space') {
    if (state === 'running') { e.preventDefault(); if (!e.repeat && !charge) startCharge(); }
    else if ((state === 'ready' || state === 'over') && !e.target.closest('button, a, input')) { e.preventDefault(); start(); }
  }
  if (e.code === 'Escape' && document.body.classList.contains('menu-open')) { setMenu(false); return; }
  if ((e.code === 'KeyP' || e.code === 'Escape') && state === 'running') pause();
});
addEventListener('ldu-dialog-open', () => { if (state === 'running') pause(); });
addEventListener('keyup', (e) => {
  if (e.code === 'Space' && state === 'running' && charge && aimPointer === null && throwPointer === null) release(aim || hover);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'running') pause(); });

// ---------- Phones: the game fills the screen, and the towns are in a menu ----------
function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('menuBtn').setAttribute('aria-expanded', String(open));
  $('menuShade').hidden = !open;
  if (open) { if (state === 'running') pause(); $('menuClose').focus(); } else $('menuBtn').focus();
}
$('menuBtn').addEventListener('click', () => setMenu(true));
$('menuClose').addEventListener('click', () => setMenu(false));
$('menuShade').addEventListener('click', () => setMenu(false));

// ---------- Panels ----------
function renderLevels() {
  $('towns').replaceChildren(...TOWNS.map((t, i) => {
    const stars = best[i]?.stars || 0;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `level-btn${i === town ? ' is-current' : ''}`;
    b.setAttribute('aria-pressed', String(i === town));
    b.disabled = !unlocked(i); // switching mid-run just drops that run
    b.setAttribute('aria-label', `${t.name}${unlocked(i) ? `, ${stars} of 3 stars` : ', locked'}`);
    const num = document.createElement('span'); num.className = 'level-num'; num.textContent = t.name;
    const st = document.createElement('span'); st.className = 'level-stars'; st.setAttribute('aria-hidden', 'true');
    st.textContent = unlocked(i) ? '★★★'.slice(0, stars) + '☆☆☆'.slice(stars) : 'Locked';
    b.append(num, st);
    b.addEventListener('click', () => { setUp(i); showStart(); if (document.body.classList.contains('menu-open')) setMenu(false); });
    return b;
  }));
  // When the levels are a row you swipe along, keep the current one in view
  const nav = $('towns'); const cur = nav.querySelector('.is-current');
  if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
}

function showStart() {
  music(false);
  state = 'ready';
  $('throwBtn').hidden = true;
  const T = TOWNS[town];
  $('startTitle').textContent = T.name;
  $('startBlurb').textContent = T.blurb;
  $('startPanel').hidden = false;
  $('overPanel').hidden = true;
  $('pausePanel').hidden = true;
  renderLevels();
}

function updateHud() {
  $('score').textContent = score.toLocaleString('en-AU');
  $('streak').textContent = `×${Math.min(5, 1 + Math.floor(streak / 3))}`;
  $('bags').textContent = String(bags);
  $('served').textContent = `${served} of ${total}`;
}

function start() {
  setUp(town);
  state = 'running';
  $('throwBtn').hidden = false;
  for (const id of ['startPanel', 'overPanel', 'pausePanel']) $(id).hidden = true;
  renderLevels();
  last = null;
  play('siren');
  music(true);
  requestAnimationFrame(loop);
}
function pause() { music(false); $('throwBtn').hidden = true; state = 'paused'; aim = null; aimPointer = null; charge = null; $('pausePanel').hidden = false; $('resumeBtn').focus(); }
function resume() { if (state !== 'paused') return; music(true); $('throwBtn').hidden = false; state = 'running'; $('pausePanel').hidden = true; last = null; requestAnimationFrame(loop); }

$('startBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', start);
$('pauseBtn').addEventListener('click', () => (state === 'running' ? pause() : state === 'paused' ? resume() : null));
$('resumeBtn').addEventListener('click', resume);
$('nextBtn').addEventListener('click', () => { setUp(town + 1); showStart(); });

function finish() {
  state = 'over';
  $('throwBtn').hidden = true;
  aim = null; aimPointer = null; charge = null;
  const share = total ? served / total : 0;
  const stars = share >= 0.95 ? 3 : share >= 0.8 ? 2 : share >= 0.6 ? 1 : 0;
  music(false);
  play(stars ? 'finishGood' : 'finishNone');
  const before = best[town] || { stars: 0, score: 0 };
  best[town] = { stars: Math.max(before.stars, stars), score: Math.max(before.score, score) };
  saveBest('fire-best', best);
  $('overStars').replaceChildren(...[0, 1, 2].map((i) => {
    const s = document.createElement('span');
    s.textContent = '★';
    if (i < stars) s.className = 'is-on';
    return s;
  }));
  $('overStars').setAttribute('aria-label', `${stars} of 3 stars`);
  $('overTitle').textContent = `${TOWNS[town].name}: ${score.toLocaleString('en-AU')} points`;
  $('overDetail').textContent = `${served} of ${total} kids got lollies${missed ? `, and ${missed} missed out` : ''}. ${
    stars === 3 ? 'Every kid in town is happy. Legend!' : stars ? 'Get lollies to more of them for the next star.' : 'Get lollies to 6 in 10 kids for a star.'}`;
  $('overBest').textContent = `Your best here: ${best[town].score.toLocaleString('en-AU')}`;
  const next = town + 1 < TOWNS.length && unlocked(town + 1);
  $('nextBtn').hidden = !next;
  if (next) $('nextBtn').textContent = `Next: ${TOWNS[town + 1].name}`;
  $('overPanel').hidden = false;
  renderLevels();
  (next ? $('nextBtn') : $('againBtn')).focus();
}

// ---------- The loop ----------
let last = null;
function loop(now) {
  if (state !== 'running') return;
  const dt = last === null ? 0 : Math.min(1 / 30, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  if (state === 'running') requestAnimationFrame(loop);
}

function update(dt) {
  const T = TOWNS[town];
  time += dt;
  // Slow right down past the shop fire to have a look, like everyone does.
  const buildingOnScreen = FIRE_X + 71 - cam;
  const rubberneck = T.theme === 'beach' && buildingOnScreen < W * 0.88 && buildingOnScreen > W * 0.12;
  speedNow += ((rubberneck ? T.speed * 0.7 : T.speed) - speedNow) * Math.min(1, dt * 1.5);
  truckX += speedNow * dt;
  cam = camFor(truckX);


  // Magpies swoop through and take lollies out of the air.
  if (T.magpies && time > 4 && Math.random() < dt * (T.speed / T.magpies) * 1.6) {
    magpies.push({ x: cam + W + 40, z: rand(0.25, 0.75), h: rand(50, 90), t: 0, vx: -rand(140, 190) });
  }
  for (const m of magpies) {
    m.t += dt;
    m.x += m.vx * dt;
    m.hNow = m.h + Math.sin(m.t * 5) * 14;
  }
  magpies = magpies.filter((m) => m.x > cam - 80);

  for (const l of lollies) {
    l.t += dt;
    if (l.stolen) continue;
    const p = lollyAt(l, Math.min(l.t, T_FLIGHT));
    for (const m of magpies) {
      if (m.full) continue;
      if (Math.abs(p.x - m.x) < 16 && Math.abs(p.z - m.z) < 0.12 && Math.abs(p.h - m.hNow) < 18) {
        l.stolen = true; m.full = true; streak = 0;
        play('magpie');
        const near = kids.filter((k) => k.state === 'wait' && Math.abs(k.x - p.x) < 140);
        if (near.length) say(pickOf(near), 'magpie');
        pops.push({ x: p.x, z: p.z, h: p.h, text: 'Magpie nicked it!', t: 0, good: false });
        updateHud();
      }
    }
    if (!l.stolen && l.t >= T_FLIGHT) { l.done = true; land(l); }
  }
  lollies = lollies.filter((l) => !l.done && !l.stolen);

  let talking = 0;
  for (const k of kids) {
    k.t += dt;
    if (k.sayT > 0) { k.sayT -= dt; talking++; }
    if (k.state === 'knocked' && k.t > 2.4) { k.state = 'sad'; k.t = 0; }
    if (k.state === 'wait' && k.x < truckX - 70) {
      k.state = 'sad'; k.t = 0; missed++;
      if (Math.random() < 0.6) say(k, 'sad', 1.8);
    }
  }
  const families = new Set();
  for (const f of folks) {
    if (f.sayT > 0) { f.sayT -= dt; talking++; }
    families.add(f.family);
  }
  for (const fam of families) if (fam.cheer > 0) fam.cheer -= dt;
  for (const f of folks) {
    if (talking >= 3) break;
    if (f.sayT > 0 || f.x < truckX || f.x > truckX + 360) continue;
    if (Math.random() < dt * 0.08) { say(f, 'parentWait', 1.7); talking++; }
  }
  // Kids coming up ahead call out to Santa (a few at a time, so it stays readable).
  for (const k of kids) {
    if (talking >= 3) break;
    if (k.state !== 'wait' || k.sayT > 0 || k.x < truckX || k.x > truckX + 420) continue;
    if (Math.random() < dt * 0.35) {
      const pool = k.kind === 'sign' && Math.random() < 0.5 ? 'sign'
        : T.theme !== 'country' && Math.random() < 0.3 ? T.theme : 'wait';
      say(k, pool, 1.7);
      talking++;
    }
  }
  for (const p of pops) p.t += dt;
  pops = pops.filter((p) => p.t < 1.5);
  for (const l of landed) l.t += dt;
  landed = landed.filter((l) => l.x > cam - 40 && !(l.gone && l.t > 0.6));

  // Kids point out the fire as it comes into view
  if (T.theme === 'beach' && fireSeen !== null && !fireShouted && time - fireSeen > 0.8) {
    fireShouted = true;
    for (const k of kids.filter((k) => k.sayT <= 0 && k.x > cam && k.x < cam + W).slice(0, 2)) say(k, 'fire', 2);
  }
  // The Toll chopper on the waterfront (the city only): takes off as the truck comes along.
  if (T.theme === 'city') {
    if (heli.t === null && PAD - cam < W - 24) heli.t = 0;
    if (heli.t !== null) {
      heli.t += dt;
      const react = (kind, n) => {
        const near = kids.filter((k) => k.sayT <= 0 && k.x > cam && k.x < cam + W).sort(() => Math.random() - 0.5).slice(0, n);
        for (const k of near) say(k, kind, 2);
      };
      if (!heli.sputter && heli.t > H_TROUBLE) { heli.sputter = true; play('sputter'); }
      if (heli.shouted === 0 && heli.t > H_CRASH) { heli.shouted = 1; play('crash'); react('crash', 3); }
      if (heli.shouted === 1 && heli.t > H_CRASH + 1.6) { heli.shouted = 2; react('pilot', 2); }
    }
  }

  if (truckX > T.length + 260) finish();
}

// ---------- Drawing ----------
const sx = (x) => x - cam;

function draw() {
  if (truckX === undefined) setUp(town);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const T = TOWNS[town];
  drawSky(T);
  drawShops(T);
  drawStreet(T);

  // Back to front: the far kerb, the truck, then the near kerb.
  const people = [...kids, ...folks].sort((a, b) => b.z - a.z);
  const far = people.filter((k) => k.z > 0.5);
  const near = people.filter((k) => k.z <= 0.5);
  for (const l of landed.filter((l) => l.z > LANE_Z)) drawLanded(l);
  if (T.theme === 'beach') drawFireScene();
  for (const k of far) (k.pose ? drawGrownUp(k) : drawKid(k));
  drawTruck();
  for (const l of landed.filter((l) => l.z <= LANE_Z)) drawLanded(l);
  for (const k of near) (k.pose ? drawGrownUp(k) : drawKid(k));
  if (T.theme === 'city') drawBarrier(NEAR_Z - 0.06);

  for (const l of lollies) drawLolly(l);
  for (const m of magpies) drawMagpie(m);
  drawAim();
  for (const p of pops) drawPop(p);
}

function drawSky(T) {
  const g = ctx.createLinearGradient(0, 0, 0, 150);
  if (T.theme === 'city') { g.addColorStop(0, '#081320'); g.addColorStop(1, '#1d3c63'); }
  else if (T.theme === 'beach') { g.addColorStop(0, '#5b7fbf'); g.addColorStop(1, '#ffc58a'); }
  else { g.addColorStop(0, '#ff8a4c'); g.addColorStop(1, '#ffd27a'); }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 100);
  if (T.theme === 'city') {
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 30; i++) ctx.fillRect(hash(i) * W, hash(i + 40) * 60, 1.3, 1.3);
  } else {
    ctx.fillStyle = 'rgba(255,241,184,0.9)';
    ctx.beginPath(); ctx.arc(W * 0.82, 24, 16, 0, Math.PI * 2); ctx.fill();
  }
  if (T.theme === 'beach') {
    ctx.fillStyle = '#2f7fb8';
    ctx.fillRect(0, 44, W, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let x = -((cam * 0.2) % 30); x < W; x += 30) ctx.fillRect(x, 49, 12, 1.5);
  }
}

const SHOPS = {
  country: [['PUB', '#7a3b2e', 'pub'], ['BAKERY', '#e6c3b3', 'shop'], ['SERVO', '#f4efe4', 'servo'], ['GENERAL STORE', '#c9d6e3', 'shop'], ['FIRE SHED', '#c92e37', 'shed'], ['NEWSAGENT', '#e9d8b8', 'shop']],
  beach: [['FISH & CHIPS', '#7fc8e8', 'shop'], ['SURF SHOP', '#ffd27a', 'shop'], ['GELATO', '#ffc2dc', 'shop'], ['CAFE', '#cfe0c9', 'shop'], ['SURF CLUB', '#f4efe4', 'pub']],
  city: [['', '#2a3a55', 'tower'], ['', '#3a2f4a', 'tower'], ['DEPT STORE', '#4a3a2a', 'store'], ['', '#24364a', 'tower'], ['ARCADE', '#3a4a3a', 'store']],
};

// ---------- The waterfront and the Toll 206 (The Big City Parade) ----------
const PAD = 2750;
const BEACH = [PAD - 300, PAD + 950];
const H_SPIN = 0.8; const H_LIFT = 2; const H_TROUBLE = 3.4; const H_FALL = 4.8; const H_CRASH = 5.9;
const H_SPEED = 140;
const H_SIZE = 1.5;

function drawWaterfront() {
  const base = groundY(1.05);
  const x0 = BEACH[0] - cam;
  const x1 = BEACH[1] - cam;
  if (x1 < 0 || x0 > W) return;
  // The sea at night, the moon on the water, then the sand
  ctx.fillStyle = '#0f2a4a'; ctx.fillRect(x0, 36, x1 - x0, 24);
  ctx.fillStyle = 'rgba(255,241,184,0.35)';
  for (let k = 0; k < 5; k++) ctx.fillRect(x0 + 380 + Math.sin(time * 2 + k) * 4, 40 + k * 4, 30 - k * 4, 1.5);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let x = x0 + 10; x < x1; x += 34) ctx.fillRect(x + Math.sin(time + x) * 3, 58, 14, 1.4);
  ctx.fillStyle = '#d8c48f'; ctx.fillRect(x0, 60, x1 - x0, base - 60);
  for (const px of [60, 520, 760, 1120]) drawTree(x0 + px, base, 'beach');
  // The helipad
  const hx = PAD - cam;
  ctx.fillStyle = '#5a5f69'; ctx.beginPath(); ctx.ellipse(hx, 78, 30, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(hx, 78, 24, 4.6, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = '800 6px "Bricolage Grotesque Variable", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('H', hx, 78.4);
  ctx.textBaseline = 'alphabetic';
  for (const dx of [-30, 30]) { ctx.fillStyle = Math.floor(time * 2) % 2 ? '#ff3b47' : '#5a1015'; ctx.beginPath(); ctx.arc(hx + dx, 78, 1.6, 0, Math.PI * 2); ctx.fill(); }
  drawChopper();
}

/** Where the chopper is at time t: x along the street, height above the sand, its spin and its tilt. */
function chopperAt(t) {
  if (t === null || t < H_LIFT) {
    const u = t === null ? 0 : Math.max(0, (t - H_SPIN) / (H_LIFT - H_SPIN));
    return { x: PAD, h: 42 * u * u * (3 - 2 * u), flip: 1, tilt: 0, rotor: t !== null };
  }
  if (t < H_CRASH) {
    const x = PAD + (t - H_LIFT) * H_SPEED;
    const trouble = Math.max(0, t - H_TROUBLE);
    let h = 42 + Math.sin(t * 7) * Math.min(8, trouble * 6);
    if (t > H_FALL) { const u = (t - H_FALL) / (H_CRASH - H_FALL); h *= 1 - u * u; }
    // Spinning round faster and faster once the tail rotor goes
    const spin = trouble * trouble * 5;
    return { x, h, flip: trouble ? Math.cos(spin) : 1, tilt: Math.sin(t * 9) * Math.min(0.35, trouble * 0.3), rotor: true, smoke: trouble > 0 };
  }
  return { x: PAD + (H_CRASH - H_LIFT) * H_SPEED, h: -3, flip: 1, tilt: 0.55, rotor: false, crashed: true };
}

function drawChopper() {
  const t = heli.t;
  const c = chopperAt(t);
  const x = c.x - cam;
  const ground = 80;
  const y = ground - c.h;
  // Its shadow on the sand
  if (!c.crashed) { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x, ground + 1, 22 - c.h * 0.2, 3, 0, 0, Math.PI * 2); ctx.fill(); }
  // Smoke: a trail while it's in trouble, then a column from the wreck
  if (c.smoke || c.crashed) {
    for (let k = 0; k < 7; k++) {
      const age = ((time * 0.8 + k / 7) % 1);
      const sxp = c.crashed ? x - 6 + Math.sin(k * 3 + time) * 3 : x - 33 * c.flip - age * 30;
      const syp = c.crashed ? y - 9 - age * 50 : y - 6 - age * 10;
      ctx.fillStyle = `rgba(90,90,96,${(1 - age) * 0.55})`;
      ctx.beginPath(); ctx.arc(sxp, syp, 3 + age * 7, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(c.tilt);
  ctx.scale((c.flip || 0.05) * H_SIZE, H_SIZE);
  // Skids
  ctx.strokeStyle = '#2a2f36'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(12, 0); ctx.moveTo(-6, 0); ctx.lineTo(-5, -3); ctx.moveTo(6, 0); ctx.lineTo(5, -3); ctx.stroke();
  // Tail boom, fin and tail rotor
  ctx.fillStyle = '#f4f4f4';
  ctx.beginPath(); ctx.moveTo(-6, -9); ctx.lineTo(-28, -10); ctx.lineTo(-28, -8); ctx.lineTo(-6, -5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1d3f7a';
  ctx.beginPath(); ctx.moveTo(-26, -10); ctx.lineTo(-30, -17); ctx.lineTo(-27, -17); ctx.lineTo(-23, -10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1d3f7a';
  ctx.font = '800 3.6px "Bricolage Grotesque Variable", system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('206', -17, -6.2);
  ctx.strokeStyle = '#2a2f36'; ctx.lineWidth = 0.8;
  const tr = c.rotor && !c.smoke ? 4 : c.rotor ? 2 + Math.sin(time * 30) * 1.5 : 3;
  ctx.beginPath(); ctx.moveTo(-29, -9 - tr); ctx.lineTo(-29, -9 + tr); ctx.stroke();
  // Cabin: a JetRanger's rounded bubble, white with the blue stripe
  ctx.fillStyle = '#f7f7f7';
  ctx.beginPath(); ctx.moveTo(-8, -4); ctx.quadraticCurveTo(-9, -15, 2, -15); ctx.quadraticCurveTo(13, -14, 13, -6); ctx.quadraticCurveTo(12, -3, 8, -3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1d3f7a'; ctx.fillRect(-8, -7, 20, 2);
  ctx.fillStyle = '#9fd0ef';
  ctx.beginPath(); ctx.moveTo(5, -14); ctx.quadraticCurveTo(12, -13, 12.5, -8); ctx.lineTo(5, -8); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1d3f7a';
  ctx.font = '800 4px "Bricolage Grotesque Variable", system-ui, sans-serif';
  ctx.fillText('TOLL', -1, -9);
  // Mast and main rotor (a blur while it's turning, a bent blade once it's down)
  ctx.fillStyle = '#2a2f36'; ctx.fillRect(0, -18, 2, 3);
  ctx.strokeStyle = 'rgba(40,44,52,0.9)'; ctx.lineWidth = 1;
  ctx.beginPath();
  if (c.crashed) { ctx.moveTo(1, -18); ctx.lineTo(16, -14); ctx.moveTo(1, -18); ctx.lineTo(-8, -24); }
  else if (c.rotor) { const r = 22 * Math.abs(Math.cos(time * 28)); ctx.moveTo(1 - r, -18); ctx.lineTo(1 + r, -18); }
  else { ctx.moveTo(-20, -18); ctx.lineTo(22, -18); }
  ctx.stroke();
  ctx.restore();
  if (c.crashed) {
    // A pile of sand thrown up in front, and the pilot climbing out to wave
    ctx.fillStyle = '#cdb77d'; ctx.beginPath(); ctx.ellipse(x + 15, ground, 20, 5, 0, Math.PI, Math.PI * 2); ctx.fill();
    if (t > H_CRASH + 0.9) {
      const px = x - 34;
      const wave = Math.sin(time * 8) * 0.5;
      ctx.fillStyle = '#2a3a55'; ctx.fillRect(px - 2, ground - 8, 4, 8);
      ctx.fillStyle = '#e8e8e8'; ctx.fillRect(px - 3, ground - 15, 6, 8);
      ctx.fillStyle = '#f1c7a0'; ctx.beginPath(); ctx.arc(px, ground - 18, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(px, ground - 19, 2.8, Math.PI, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#f1c7a0'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(px + 2, ground - 14); ctx.lineTo(px + 2 + Math.cos(-1.2 + wave) * 6, ground - 14 + Math.sin(-1.2 + wave) * 6); ctx.stroke();
    }
  }
}

function drawShops(T) {
  if (T.theme === 'city') drawWaterfront();
  const list = SHOPS[T.theme];
  const base = groundY(1.05);
  const step = 150;
  const par = 1; // the shops are on the far footpath, so they move with it
  const first = Math.floor((cam * par) / step) - 1;
  for (let i = first; i < first + Math.ceil(W / step) + 3; i++) {
    const [label, colour, kind] = list[((i % list.length) + list.length) % list.length];
    const x = i * step - cam * par;
    const w = step - 8;
    if (T.theme === 'city' && i * step + w > BEACH[0] && i * step < BEACH[1]) continue; // the waterfront's here
    const burning = T.theme === 'beach' && i === FIRE_I;
    if (T.theme !== 'city' && !burning && hash(i) < 0.18) { drawTree(x + w / 2, base, T.theme); continue; }
    const hgt = kind === 'tower' ? 86 : kind === 'pub' ? 66 : kind === 'store' ? 74 : 46 + hash(i) * 10;
    const top = base - hgt;
    ctx.fillStyle = colour;
    ctx.fillRect(x, top, w, hgt);
    if (kind === 'tower' || kind === 'store') {
      for (let wy = top + 10; wy < base - 20; wy += 16) for (let wx = x + 10; wx < x + w - 12; wx += 18) {
        ctx.fillStyle = hash(wx * 3 + wy) > 0.35 ? '#ffd27a' : '#1a2433';
        ctx.fillRect(wx, wy, 9, 8);
      }
    } else {
      // Shopfront windows and an awning (or a pub's balcony)
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(x + 10, base - 30, w - 20, 22);
      ctx.fillStyle = T.theme === 'beach' ? '#e23c45' : '#3f5a4a';
      for (let k = 0; k < w; k += 12) { ctx.fillStyle = (k / 12) % 2 ? '#fff' : (T.theme === 'beach' ? '#2f7fb8' : '#c92e37'); ctx.fillRect(x + k, base - 40, 12, 8); }
      if (kind === 'pub') {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2;
        ctx.strokeRect(x + 4, top + 26, w - 8, 14);
        for (let k = x + 8; k < x + w - 6; k += 6) { ctx.beginPath(); ctx.moveTo(k, top + 26); ctx.lineTo(k, top + 40); ctx.stroke(); }
      }
      if (kind === 'servo') { ctx.fillStyle = '#e23c45'; ctx.fillRect(x - 4, top - 8, w + 8, 8); }
      if (kind === 'shed') { ctx.fillStyle = '#fff'; ctx.fillRect(x + w / 2 - 22, base - 44, 44, 36); ctx.fillStyle = '#c92e37'; for (let k = 0; k < 36; k += 6) ctx.fillRect(x + w / 2 - 22, base - 44 + k, 44, 2); }
    }
    if (label) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.font = '800 9px "Bricolage Grotesque Variable", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = kind === 'tower' || kind === 'store' ? '#ffd27a' : '#2a1d12';
      ctx.fillText(label, x + w / 2, top + 14);
    }
    // Christmas lights along each roofline
    for (let k = 4; k < w; k += 10) {
      const c = COLOURS[(Math.floor(k / 10) + i) % 4];
      const on = 0.6 + 0.4 * Math.sin(time * 4 + k + i);
      ctx.globalAlpha = on;
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(x + k, top + 2 + Math.sin((k / w) * Math.PI) * 3, 1.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (burning) drawBurning(x, top, w, base);
  }
}

// ---------- The shop fire (Seagull Bay) ----------
const FIRE_I = 17; // which shop in the row
const FIRE_X = FIRE_I * 150; // where it is along the street
let fireSeen = null;
let fireShouted = false;
let filmer = null; // where the filming bloke is in the street, and when he got knocked down // when it first came into view, to run the filming bloke's routine from there

/** Flames out the windows and roof, and the shop scorched behind them. */
function drawBurning(x, top, w, base) {
  ctx.fillStyle = 'rgba(30,18,10,0.45)'; ctx.fillRect(x, top, w, base - top);
  const glow = 0.6 + 0.4 * Math.sin(time * 13);
  ctx.fillStyle = `rgba(255,${120 + glow * 60},40,0.9)`; ctx.fillRect(x + 10, base - 30, w - 20, 22);
  const flame = (fx, fy, size, k) => {
    const h = size * (0.75 + 0.35 * Math.sin(time * 11 + k * 1.7) + 0.15 * Math.sin(time * 23 + k));
    const sway = Math.sin(time * 6 + k) * size * 0.2;
    ctx.fillStyle = '#ff6a1a';
    ctx.beginPath(); ctx.moveTo(fx - size * 0.45, fy); ctx.quadraticCurveTo(fx - size * 0.4 + sway, fy - h * 0.6, fx + sway, fy - h); ctx.quadraticCurveTo(fx + size * 0.4 + sway, fy - h * 0.6, fx + size * 0.45, fy); ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.moveTo(fx - size * 0.22, fy); ctx.quadraticCurveTo(fx - size * 0.2 + sway, fy - h * 0.35, fx + sway * 0.8, fy - h * 0.55); ctx.quadraticCurveTo(fx + size * 0.2 + sway, fy - h * 0.35, fx + size * 0.22, fy); ctx.fill();
  };
  for (let k = 0; k < 7; k++) flame(x + 10 + k * ((w - 20) / 6), top + 4, 24 + (k % 3) * 8, k);
  for (let k = 0; k < 4; k++) flame(x + 22 + k * ((w - 44) / 3), base - 10, 16, k + 9);
}

/** A parked brigade tanker, small, side on, lights going. */
function drawParkedTruck(x, gy, facing) {
  ctx.save();
  ctx.translate(x, gy);
  ctx.scale(facing * 0.62, 0.62);
  const RED = '#d6262f';
  const flash = Math.floor(time * 6 + x) % 2;
  for (const wx of [30, 60, 172]) { ctx.fillStyle = '#161616'; ctx.beginPath(); ctx.arc(wx, 0, 12, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#c8c8c8'; ctx.beginPath(); ctx.arc(wx, 0, 5, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#3a3f46'; ctx.fillRect(2, -14, 196, 4);
  ctx.fillStyle = RED; ctx.fillRect(16, -54, 92, 40); ctx.fillRect(110, -38, 32, 24);
  ctx.beginPath(); ctx.moveTo(144, -14); ctx.lineTo(144, -74); ctx.lineTo(191, -74); ctx.quadraticCurveTo(197, -72, 197, -66); ctx.lineTo(197, -14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4f4f4'; ctx.fillRect(144, -74, 53, 5);
  ctx.fillStyle = '#bfe3ff'; ctx.fillRect(158, -64, 32, 20);
  ctx.fillStyle = '#d6262f'; ctx.beginPath(); ctx.ellipse(7, -28, 5.5, 13, 0, 0, Math.PI * 2); ctx.fill();
  for (let k = 0; k < 196; k += 8) { ctx.fillStyle = (k / 8) % 2 ? '#ffcc1f' : RED; ctx.fillRect(2 + k, -22, 8, 6); }
  ctx.fillStyle = '#333'; ctx.fillRect(150, -80, 42, 6);
  ctx.fillStyle = flash ? '#ff3b47' : '#5a1015'; ctx.fillRect(151, -79, 19, 4);
  ctx.fillStyle = flash ? '#1a2a5a' : '#5fb8ff'; ctx.fillRect(172, -79, 19, 4);
  ctx.restore();
  if (!REDUCED) {
    ctx.fillStyle = flash ? 'rgba(255,59,71,0.22)' : 'rgba(95,184,255,0.22)';
    ctx.beginPath(); ctx.arc(x + facing * 106, gy - 48, 16, 0, Math.PI * 2); ctx.fill();
  }
}

/** A firie in yellow turnout gear. `aimAt` is where their hose sprays; `turned` when they're telling someone off. */
function drawFirie(x, gy, facing, aimAt, turned) {
  const f = turned ? -facing : facing;
  ctx.save();
  ctx.translate(x, gy);
  ctx.fillStyle = '#2a2a2a'; ctx.fillRect(-5, -14, 4, 14); ctx.fillRect(1, -14, 4, 14);
  ctx.fillStyle = '#e8c23a'; ctx.fillRect(-7, -32, 14, 20);
  ctx.fillStyle = '#d9e021'; ctx.fillRect(-7, -18, 14, 2.2); ctx.fillRect(-7, -27, 14, 2.2);
  ctx.fillStyle = '#f1c7a0'; ctx.beginPath(); ctx.arc(0, -37, 5.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f4f4f4'; ctx.beginPath(); ctx.arc(0, -39, 6, Math.PI, Math.PI * 2); ctx.fill(); ctx.fillRect(-7 * f, -39.5, 14, 2);
  ctx.strokeStyle = '#e8c23a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath();
  if (turned) { ctx.moveTo(4 * f, -28); ctx.lineTo(14 * f, -38); } // pointing: back it up
  else { ctx.moveTo(3 * f, -28); ctx.lineTo(10 * f, -24); }
  ctx.stroke();
  ctx.restore();
  if (!turned && aimAt) {
    // The hose and its spray, arcing onto the fire
    const nx = x + 12 * facing;
    const ny = gy - 24;
    ctx.strokeStyle = '#7a1c1c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - 6 * facing, gy - 2); ctx.quadraticCurveTo(x + 2 * facing, gy - 2, nx, ny); ctx.stroke();
    ctx.strokeStyle = 'rgba(210,235,255,0.85)'; ctx.lineWidth = 2.2;
    ctx.setLineDash([5, 4]); ctx.lineDashOffset = -time * 70;
    ctx.beginPath(); ctx.moveTo(nx, ny); ctx.quadraticCurveTo((nx + aimAt[0]) / 2, Math.min(ny, aimAt[1]) - 34, aimAt[0], aimAt[1]); ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** The bloke filming on his phone, creeping in too close. */
function drawFilmer(x, gy, facing, walking) {
  const step = walking ? Math.sin(time * 10) * 3 : 0;
  ctx.save();
  ctx.translate(x, gy);
  ctx.fillStyle = '#e9b48f'; ctx.fillRect(-5 + step, -14, 3.5, 13); ctx.fillRect(1.5 - step, -14, 3.5, 13);
  ctx.fillStyle = '#2a2a2a'; ctx.fillRect(-6 + step, -1.5, 6, 1.5); ctx.fillRect(1 - step, -1.5, 6, 1.5);
  ctx.fillStyle = '#3a6ea5'; ctx.fillRect(-7, -24, 14, 11);
  ctx.fillStyle = '#e23c45'; ctx.fillRect(-8, -42, 16, 19);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (const [dx, dy] of [[-4, -38], [3, -33], [-2, -28], [4, -40]]) { ctx.beginPath(); ctx.arc(dx, dy, 1.6, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = '#e9b48f'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(5 * facing, -38); ctx.lineTo(12 * facing, -48); ctx.stroke();
  ctx.fillStyle = '#1a1a1a'; ctx.fillRect(10 * facing - 3, -57, 6, 10);
  ctx.fillStyle = '#5fb8ff'; ctx.fillRect(10 * facing - 2, -56, 4, 8);
  ctx.fillStyle = '#ff3b47'; ctx.beginPath(); ctx.arc(10 * facing, -59, 1.2, 0, Math.PI * 2); ctx.fill(); // recording
  ctx.fillStyle = '#e9b48f'; ctx.beginPath(); ctx.arc(0, -48, 6.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c92e37'; ctx.beginPath(); ctx.arc(0, -51, 6.8, Math.PI, Math.PI * 2); ctx.fill(); ctx.fillRect(0, -52, 10 * facing, 2);
  ctx.restore();
}

function drawFireScene() {
  const bx = FIRE_X - cam; // the burning shop's left edge, on screen
  if (bx < -520 || bx > W + 520) return;
  if (fireSeen === null && bx < W * 0.8) fireSeen = time; // start the routine once you can see it
  const t = fireSeen === null ? 0 : time - fireSeen;
  const base = groundY(1.05);
  const gy = groundY(0.99);
  // Smoke billowing up and drifting off
  for (let k = 0; k < 24; k++) {
    const age = (time * 0.25 + k / 24) % 1;
    const sxp = bx + 30 + (k % 6) * 16 - age * 110 + Math.sin(k * 2.1 + time) * 6;
    const syp = base - 60 - age * 170;
    ctx.fillStyle = `rgba(55,52,58,${(1 - age) * 0.6})`;
    ctx.beginPath(); ctx.arc(sxp, syp, 10 + age * 26, 0, Math.PI * 2); ctx.fill();
  }
  drawParkedTruck(bx - 128, groundY(0.9), 1);
  drawParkedTruck(bx + 432, groundY(0.9), -1);
  // The filming bloke's routine: creeps in, gets told off, argues, backs off, repeats
  const cycle = 6.5;
  const c = t % cycle;
  const round = Math.floor(t / cycle);
  const near = bx + 172;
  const far = bx + 290;
  let fx = far; const facing = -1; let walking = false;
  if (c < 1.8) { fx = far + (near - far) * (c / 1.8); walking = true; }
  else if (c < 4.6) { fx = near; }
  else { fx = near + (far - near) * Math.min(1, (c - 4.6) / 1.6); walking = c < 6.2; }
  let tellingOff = c > 1.9 && c < 4.2;
  // Once he's been knocked down he stays down, right where he fell
  const down = filmer && filmer.down ? time - filmer.down : null;
  if (down !== null) { fx = filmer.x - cam; walking = false; tellingOff = false; }
  drawFirie(bx + 30, gy, 1, [bx + 60, base - 40], false);
  drawFirie(bx + 128, gy, -1, [bx + 100, base - 52], false);
  drawFirie(bx + 150, gy + 2, -1, [bx + 120, base - 30], tellingOff);
  if (down !== null) {
    // Flat on his back, phone on the footpath
    ctx.save(); ctx.translate(fx, gy + 3); ctx.rotate(Math.PI / 2 * Math.min(1, down * 6)); ctx.translate(-fx, -(gy + 3));
    drawFilmer(fx, gy + 3, facing, false);
    ctx.restore();
    ctx.fillStyle = '#1a1a1a'; ctx.fillRect(fx + 22, gy, 7, 4); ctx.fillStyle = '#5fb8ff'; ctx.fillRect(fx + 23, gy + 0.5, 5, 3);
    if (down < 3.2) drawBubble(fx + 20, gy - 30, LINES.filmerDown[Math.floor(filmer.down) % LINES.filmerDown.length], Math.min(1, (3.2 - down) * 4));
    if (down > 0.9 && down < 4.2) drawBubble(bx + 150, gy - 58, LINES.firieTold[Math.floor(filmer.down) % LINES.firieTold.length], Math.min(1, (4.2 - down) * 4));
  } else {
    drawFilmer(fx, gy + 3, facing, walking);
    if (tellingOff) drawBubble(bx + 150, gy - 58, LINES.firie[round % LINES.firie.length], Math.min(1, (4.2 - c) * 4));
    if (c > 3.1 && c < 5.2) drawBubble(fx, gy - 76, LINES.filmer[round % LINES.filmer.length], Math.min(1, (5.2 - c) * 4));
  }
  if (!filmer) filmer = { x: fx + cam, z: zAt(gy + 3), down: 0 };
  else if (!filmer.down) filmer.x = fx + cam;
}

function drawTree(x, base, theme) {
  if (theme === 'beach') {
    ctx.strokeStyle = '#8a5a3b'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x, base); ctx.quadraticCurveTo(x + 8, base - 40, x + 4, base - 70); ctx.stroke();
    ctx.fillStyle = '#2f8f4f';
    for (let a = 0; a < 6; a++) { ctx.beginPath(); ctx.ellipse(x + 4 + Math.cos(a) * 14, base - 72 + Math.sin(a) * 5, 16, 4, a, 0, Math.PI * 2); ctx.fill(); }
  } else {
    ctx.fillStyle = '#d9cbb0'; ctx.fillRect(x - 3, base - 60, 6, 60);
    ctx.fillStyle = '#5f7f4a';
    ctx.beginPath(); ctx.ellipse(x - 10, base - 66, 22, 14, 0, 0, Math.PI * 2); ctx.ellipse(x + 14, base - 74, 18, 12, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function drawStreet(T) {
  // Far footpath, road, near footpath
  ctx.fillStyle = T.theme === 'city' ? '#5a5f69' : '#d8c9a8';
  ctx.fillRect(0, groundY(1.06), W, groundY(0.86) - groundY(1.06));
  ctx.fillStyle = T.theme === 'city' ? '#2b2f36' : '#454a52';
  ctx.fillRect(0, groundY(0.86), W, groundY(0.12) - groundY(0.86));
  ctx.fillStyle = '#c9c2b2';
  ctx.fillRect(0, groundY(0.86) - 2, W, 3);
  ctx.fillRect(0, groundY(0.12) - 1, W, 3);
  ctx.fillStyle = T.theme === 'city' ? '#6a707b' : '#e3d6b8';
  ctx.fillRect(0, groundY(0.12) + 2, W, H - groundY(0.12));
  ctx.fillStyle = T.theme === 'city' ? '#4a505a' : T.theme === 'beach' ? '#e9d9a8' : '#7fa35a';
  ctx.fillRect(0, groundY(-0.12), W, H - groundY(-0.12));
  // Centre line
  ctx.fillStyle = '#f0e2a0';
  for (let x = -(cam % 60); x < W; x += 60) ctx.fillRect(x, groundY(0.5) - 1, 30, 2);
  // Lights strung across the street on poles
  const span = 420;
  for (let i = Math.floor(cam / span) - 1; i < (cam + W) / span + 1; i++) {
    const x = i * span - cam;
    ctx.fillStyle = '#3a3a3a';
    ctx.fillRect(x - 1.5, groundY(0.98) - 90, 3, 90);
    for (let k = 0; k <= 10; k++) {
      const f = k / 10;
      const bx = x + f * (span * 0.5);
      const by = groundY(0.98) - 88 + Math.sin(f * Math.PI) * 14;
      ctx.fillStyle = COLOURS[(k + i) % 5];
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(time * 3 + k);
      ctx.beginPath(); ctx.arc(bx, by, 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // The finish banner
  const fx = T.length + 120 - cam;
  if (fx > -60 && fx < W + 60) {
    ctx.fillStyle = '#3a3a3a';
    ctx.fillRect(fx - 2, groundY(0.98) - 80, 4, 80);
    ctx.fillRect(fx + 3, groundY(0.06) - 80, 4, 80);
    ctx.fillStyle = '#2fa84f';
    ctx.fillRect(fx - 40, groundY(0.98) - 80, 80, 16);
    ctx.fillStyle = '#fff';
    ctx.font = '800 9px "Bricolage Grotesque Variable", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MERRY CHRISTMAS!', fx, groundY(0.98) - 69);
  }
}

function drawBarrier(z) {
  const y = groundY(z);
  ctx.fillStyle = 'rgba(240,240,240,0.9)';
  for (let x = -(cam % 40); x < W; x += 40) ctx.fillRect(x, y - 16, 2, 16);
  ctx.fillRect(0, y - 16, W, 2);
  ctx.fillRect(0, y - 9, W, 2);
}

// Where Santa stands on the truck: on the platform between the tank and the cab.
const SANTA_ON_TRUCK = 128;

/**
 * An Aussie bush fire brigade tanker. One flat bed runs the full length just above the wheels, and
 * on it, back (left) to front (right): the hose reels facing out the back with the pump, the water
 * tank, an open platform to stand on with a door each side (where Santa rides), then the tall cab.
 */
function drawTruck() {
  const x = sx(truckX);
  const y = groundY(LANE_Z);
  const depth = 26; // how much of the tops we see from up here
  const dx = 9; // and how far back across the truck they lean
  const flash = Math.floor(time * 6) % 2;
  const bed = y - 14; // the flat bed, just above the wheels
  const tankTop = y - 54;
  const cabTop = y - 74;
  const RED = '#d6262f';
  const DARK = '#a51c24';
  const YEL = '#ffcc1f';
  const top = (x0, x1, yy, colour, d = depth) => { // the top face of a box, seen from above
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.moveTo(x + x0, yy); ctx.lineTo(x + x1, yy); ctx.lineTo(x + x1 + dx, yy - d); ctx.lineTo(x + x0 + dx, yy - d); ctx.closePath(); ctx.fill();
  };
  const chequer = (x0, w, yy) => {
    for (let k = 0; k < w; k += 6) {
      const odd = (k / 6) % 2;
      ctx.fillStyle = odd ? YEL : RED; ctx.fillRect(x + x0 + k, yy, Math.min(6, w - k), 3.5);
      ctx.fillStyle = odd ? RED : YEL; ctx.fillRect(x + x0 + k, yy + 3.5, Math.min(6, w - k), 3.5);
    }
  };

  // Wheels: two at the back, one under the cab
  const wheel = (wx) => {
    ctx.fillStyle = '#161616'; ctx.beginPath(); ctx.arc(wx, y, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c8c8c8'; ctx.beginPath(); ctx.arc(wx, y, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7a7a7a'; ctx.beginPath(); ctx.arc(wx, y, 2, 0, Math.PI * 2); ctx.fill();
  };
  wheel(x + 30); wheel(x + 60); wheel(x + 172);

  // The flat bed: its deck seen from above, and its edge
  top(2, 198, bed, '#8f959c');
  ctx.fillStyle = '#3a3f46'; ctx.fillRect(x + 2, bed, 196, 4);
  ctx.fillStyle = '#222'; ctx.fillRect(x + 76, bed + 4, 3, 10); // mud flap

  // At the very back: the pump and the two hose reels facing out the back (seen edge on)
  ctx.fillStyle = '#b9bec5'; ctx.fillRect(x + 8, bed - 14, 10, 14);
  ctx.fillStyle = '#2a2f36'; ctx.beginPath(); ctx.arc(x + 13, bed - 8, 2.4, 0, Math.PI * 2); ctx.fill();
  const reel = (rx, ry) => {
    ctx.fillStyle = '#d6262f'; ctx.beginPath(); ctx.ellipse(rx, ry, 5.5, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#7d848c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(rx, ry, 5.5, 13, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#5b6168'; ctx.beginPath(); ctx.ellipse(rx, ry, 1.6, 4, 0, 0, Math.PI * 2); ctx.fill();
  };
  reel(x + 7 + dx, bed - 14 - depth + 2); // the far one
  reel(x + 7, bed - 14);

  // The water tank: lower than the cab, with roller-door lockers and the brigade's name
  top(16, 108, tankTop, DARK);
  ctx.fillStyle = '#e9e9e9'; ctx.beginPath(); ctx.ellipse(x + 60 + dx / 2, tankTop - depth / 2, 8, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = RED; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.ellipse(x + 60 + dx / 2, tankTop - depth / 2, 5, 3, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = RED; ctx.fillRect(x + 16, tankTop, 92, bed - tankTop);
  ctx.fillStyle = '#fff'; ctx.fillRect(x + 16, tankTop + 3, 92, 1.5);
  ctx.font = '800 6px "Bricolage Grotesque Variable", system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`${TOWNS[town].name.replace(/^The /, '').toUpperCase()} BRIGADE`, x + 62, tankTop + 11);
  ctx.fillStyle = '#e6e6e6';
  for (const lx of [20, 63]) {
    ctx.fillRect(x + lx, tankTop + 15, 41, 15);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let k = tankTop + 17; k < tankTop + 30; k += 2.6) ctx.fillRect(x + lx, k, 41, 0.7);
    ctx.fillStyle = '#e6e6e6';
  }
  chequer(16, 92, bed - 8);
  // Rear chevrons on the back of the tank
  ctx.save(); ctx.beginPath(); ctx.rect(x + 16, tankTop, 4, bed - tankTop); ctx.clip();
  for (let k = -10; k < 50; k += 6) { ctx.fillStyle = (k / 6) % 2 ? YEL : RED; ctx.beginPath(); ctx.moveTo(x + 16, tankTop + k); ctx.lineTo(x + 20, tankTop + k - 4); ctx.lineTo(x + 20, tankTop + k); ctx.lineTo(x + 16, tankTop + k + 4); ctx.fill(); }
  ctx.restore();
  // Christmas lights along the top edge of the tank
  for (let k = 0; k <= 14; k++) {
    ctx.fillStyle = COLOURS[(k + 1) % 4];
    ctx.globalAlpha = 0.7 + 0.3 * Math.sin(time * 4 + k * 1.3);
    ctx.beginPath(); ctx.arc(x + 18 + k * 6.2, tankTop + 1 + Math.abs(Math.sin(k * 1.1)) * 2, 1.7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The standing platform: the far door, Santa, then the near door in front of him (about waist high)
  ctx.fillStyle = DARK; ctx.fillRect(x + 110 + dx, bed - depth - 22, 32, 22);
  drawSanta(x + SANTA_ON_TRUCK, bed);
  ctx.fillStyle = RED; ctx.fillRect(x + 110, bed - 24, 32, 24);
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1; ctx.strokeRect(x + 111, bed - 23, 30, 22);
  ctx.fillStyle = '#ddd'; ctx.fillRect(x + 134, bed - 15, 5, 1.6);
  chequer(110, 32, bed - 8);
  ctx.strokeStyle = YEL; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x + 110, bed - 27); ctx.lineTo(x + 142, bed - 27); ctx.moveTo(x + 111, bed - 24); ctx.lineTo(x + 111, bed - 27); ctx.moveTo(x + 141, bed - 24); ctx.lineTo(x + 141, bed - 27); ctx.stroke();
  for (let k = 0; k <= 5; k++) {
    ctx.fillStyle = COLOURS[k % 4];
    ctx.globalAlpha = 0.7 + 0.3 * Math.sin(time * 4 + k);
    ctx.beginPath(); ctx.arc(x + 112 + k * 5.8, bed - 25 + Math.abs(Math.sin(k * 1.4)) * 2, 1.7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The cab: tall and flat-fronted, a white roof, a light bar, and a bull bar
  ctx.fillStyle = RED;
  ctx.beginPath(); ctx.moveTo(x + 144, bed); ctx.lineTo(x + 144, cabTop); ctx.lineTo(x + 191, cabTop); ctx.quadraticCurveTo(x + 197, cabTop + 2, x + 197, cabTop + 8); ctx.lineTo(x + 197, bed); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4f4f4';
  ctx.beginPath(); ctx.moveTo(x + 144, cabTop); ctx.lineTo(x + 191, cabTop); ctx.lineTo(x + 191 + dx, cabTop - depth * 0.7); ctx.lineTo(x + 144 + dx, cabTop - depth * 0.7); ctx.closePath(); ctx.fill();
  ctx.fillRect(x + 144, cabTop, 53, 5);
  ctx.fillStyle = '#bfe3ff'; ctx.fillRect(x + 158, cabTop + 10, 32, 20);
  ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(x + 160, cabTop + 12, 6, 16);
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1; ctx.strokeRect(x + 155, cabTop + 8, 37, bed - cabTop - 10);
  ctx.fillStyle = '#ddd'; ctx.fillRect(x + 158, cabTop + 38, 6, 2);
  chequer(144, 53, bed - 8);
  const barY = cabTop - depth * 0.35;
  ctx.fillStyle = '#333'; ctx.fillRect(x + 150, barY - 3, 42, 5);
  ctx.fillStyle = flash ? '#ff3b47' : '#5a1015'; ctx.fillRect(x + 151, barY - 2, 19, 3);
  ctx.fillStyle = flash ? '#1a2a5a' : '#5fb8ff'; ctx.fillRect(x + 172, barY - 2, 19, 3);
  if (!REDUCED) {
    ctx.fillStyle = flash ? 'rgba(255,59,71,0.25)' : 'rgba(95,184,255,0.25)';
    ctx.beginPath(); ctx.arc(x + (flash ? 160 : 181), barY, 14, 0, Math.PI * 2); ctx.fill();
  }
  // The front of the cab: the windscreen's edge, grille, lights, a mirror, the wheel arch and step
  ctx.fillStyle = '#a51c24'; ctx.fillRect(x + 193, cabTop + 6, 5, bed - cabTop - 6);
  ctx.fillStyle = '#9fd0ef'; ctx.fillRect(x + 193, cabTop + 8, 5, 24);
  ctx.fillStyle = '#1e1e1e'; ctx.fillRect(x + 193, cabTop + 40, 5, 14);
  ctx.fillStyle = '#5b6168'; for (let k = cabTop + 42; k < cabTop + 53; k += 3) ctx.fillRect(x + 193, k, 5, 1);
  ctx.fillStyle = '#fff6c2'; ctx.beginPath(); ctx.arc(x + 196, cabTop + 37, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff9a2a'; ctx.fillRect(x + 194, cabTop + 32, 4, 2.4);
  ctx.strokeStyle = '#2a2a2a'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(x + 192, cabTop + 12); ctx.lineTo(x + 201, cabTop + 10); ctx.stroke();
  ctx.fillStyle = '#2a2a2a'; ctx.fillRect(x + 200, cabTop + 6, 3, 11);
  ctx.fillStyle = '#1a1a1a'; ctx.beginPath(); ctx.arc(x + 172, y, 15, Math.PI, Math.PI * 2); ctx.fill();
  wheel(x + 172);
  ctx.fillStyle = '#3a3f46'; ctx.fillRect(x + 156, bed + 1, 14, 3);
  // Bumper and bull bar
  ctx.fillStyle = '#2a2a2a'; ctx.fillRect(x + 190, bed - 2, 15, 6);
  ctx.strokeStyle = '#8f959c'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(x + 198, bed + 2); ctx.lineTo(x + 205, bed); ctx.lineTo(x + 205, bed - 24); ctx.lineTo(x + 198, bed - 27);
  ctx.moveTo(x + 198, bed - 13); ctx.lineTo(x + 205, bed - 13); ctx.stroke();
}

function drawSanta(x, feet) {
  const pulling = Boolean(aim);
  ctx.save();
  ctx.translate(x, feet);
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(-9, -8, 7, 8); ctx.fillRect(2, -8, 7, 8);
  ctx.fillStyle = '#d9333d';
  ctx.beginPath(); ctx.ellipse(0, -24, 14, 17, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(-14, -12, 28, 4);
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(-13, -26, 26, 4);
  ctx.fillStyle = '#ffcf5a';
  ctx.fillRect(-3, -27, 6, 6);
  // Sack
  ctx.fillStyle = '#8a5a3b';
  ctx.beginPath(); ctx.ellipse(-20, -16, 9, 12, -0.3, 0, Math.PI * 2); ctx.fill();
  // Throwing arm
  ctx.strokeStyle = '#d9333d'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  const a = pulling ? -2.4 : -0.9 + Math.sin(time * 3) * 0.6;
  ctx.beginPath(); ctx.moveTo(8, -34); ctx.lineTo(8 + Math.cos(a) * 16, -34 + Math.sin(a) * 16); ctx.stroke();
  // Head
  ctx.fillStyle = '#f6d2b5';
  ctx.beginPath(); ctx.arc(0, -46, 8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(-8, -46); ctx.quadraticCurveTo(0, -28, 8, -46); ctx.quadraticCurveTo(0, -40, -8, -46); ctx.fill();
  ctx.fillStyle = '#1d140c';
  ctx.beginPath(); ctx.arc(3, -48, 1.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d9333d';
  ctx.beginPath(); ctx.moveTo(-8, -51); ctx.quadraticCurveTo(-2, -66, 14, -60); ctx.lineTo(9, -51); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(-9, -53, 19, 4);
  ctx.beginPath(); ctx.arc(15, -59, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawKid(k) {
  const x = sx(k.x);
  if (x < -40 || x > W + 40) return;
  const y = groundY(k.z);
  const s = sizeAt(k.z) * k.tall;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  let hop = 0;
  if (k.state === 'happy') hop = Math.abs(Math.sin(k.t * 9)) * 8 * Math.max(0, 1 - k.t / 2.5);
  if (k.state === 'wait') hop = Math.abs(Math.sin(time * 6 + k.phase)) * 1.5;
  ctx.translate(0, -hop);
  if (k.state === 'knocked') { ctx.translate(-10, -3); ctx.rotate(-Math.PI / 2 * Math.min(1, k.t * 6)); }
  if (k.kind === 'shoulders') {
    // A dad underneath
    ctx.fillStyle = '#2a3a55'; ctx.fillRect(-6, -26, 5, 26); ctx.fillRect(1, -26, 5, 26);
    ctx.fillStyle = '#5a7a9a'; ctx.fillRect(-9, -50, 18, 26);
    ctx.fillStyle = k.skin; ctx.beginPath(); ctx.arc(0, -57, 7, 0, Math.PI * 2); ctx.fill();
    ctx.translate(0, -58);
  }
  // Legs, shorts, shirt
  ctx.fillStyle = k.skin;
  ctx.fillRect(-5, -12, 3, 12); ctx.fillRect(2, -12, 3, 12);
  ctx.fillStyle = '#2a3a55';
  ctx.fillRect(-6, -16, 12, 6);
  ctx.fillStyle = k.shirt;
  ctx.fillRect(-6, -28, 12, 13);
  // Arms: waving while waiting, up in the air when happy, down when they missed out
  ctx.strokeStyle = k.skin; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
  const wave = Math.sin(time * 8 + k.phase) * 0.5;
  if (k.kind === 'sign' && k.state === 'wait') {
    ctx.beginPath(); ctx.moveTo(-5, -26); ctx.lineTo(-7, -38); ctx.moveTo(5, -26); ctx.lineTo(7, -38); ctx.stroke();
    ctx.fillStyle = '#fff8ea'; ctx.fillRect(-15, -52, 30, 14);
    ctx.strokeStyle = '#2a1d12'; ctx.lineWidth = 1; ctx.strokeRect(-15, -52, 30, 14);
    ctx.fillStyle = '#c92e37'; ctx.font = '800 6.5px "Bricolage Grotesque Variable", system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('LOLLIES', 0, -46.5); ctx.fillText('PLS!', 0, -40);
  } else if (k.state === 'sad') {
    ctx.beginPath(); ctx.moveTo(-5, -26); ctx.lineTo(-8, -15); ctx.moveTo(5, -26); ctx.lineTo(8, -15); ctx.stroke();
  } else if (k.state === 'scramble') {
    ctx.beginPath(); ctx.moveTo(-5, -26); ctx.lineTo(-10, -18); ctx.moveTo(5, -26); ctx.lineTo(11, -20); ctx.stroke();
  } else {
    const up = k.state === 'happy' ? -2.2 : -1.9 + wave;
    ctx.beginPath(); ctx.moveTo(-5, -26); ctx.lineTo(-5 + Math.cos(Math.PI - up - Math.PI) * -10, -26 + Math.sin(up) * 10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, -26); ctx.lineTo(5 + Math.cos(up) * 10 + 4, -26 + Math.sin(up) * 10); ctx.stroke();
  }
  // Head and hair
  ctx.fillStyle = k.skin;
  ctx.beginPath(); ctx.arc(0, -34, 6.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = k.hair;
  ctx.beginPath(); ctx.arc(0, -36, 6.6, Math.PI, Math.PI * 2); ctx.fill();
  if (k.kind === 'hat') {
    ctx.fillStyle = '#e23c45';
    ctx.beginPath(); ctx.moveTo(-7, -38); ctx.quadraticCurveTo(0, -52, 10, -46); ctx.lineTo(6, -38); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(-8, -40, 15, 3); ctx.beginPath(); ctx.arc(10, -46, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  // Face
  ctx.fillStyle = '#1d140c';
  ctx.beginPath(); ctx.arc(-2.2, -34, 0.9, 0, Math.PI * 2); ctx.arc(2.2, -34, 0.9, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a3a2a'; ctx.lineWidth = 0.9;
  ctx.beginPath();
  if (k.state === 'sad') ctx.arc(0, -29, 2.2, Math.PI + 0.4, -0.4);
  else ctx.arc(0, -32, 2.4, 0.3, Math.PI - 0.3);
  ctx.stroke();
  ctx.restore();
  if (k.sayT > 0) drawBubble(x, y - (hop + (k.kind === 'shoulders' ? 112 : k.kind === 'sign' ? 62 : k.kind === 'hat' ? 58 : 50)) * s, k.say, Math.min(1, k.sayT * 4));
}

function drawGrownUp(f) {
  const x = sx(f.x);
  if (x < -40 || x > W + 40) return;
  const y = groundY(f.z);
  const s = sizeAt(f.z) * f.tall;
  const cheering = f.family.cheer > 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const sit = f.pose === 'chair';
  if (sit) {
    // A folding camp chair
    ctx.strokeStyle = '#555'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(7, -16); ctx.moveTo(7, 0); ctx.lineTo(-9, -16); ctx.stroke();
    ctx.fillStyle = '#2f6fb0'; ctx.fillRect(-11, -20, 20, 5); ctx.fillRect(-12, -36, 5, 18);
  }
  const hip = sit ? -18 : -26;
  // Legs and thongs
  ctx.fillStyle = f.skin;
  if (sit) { ctx.fillRect(-4, hip, 12, 4); ctx.fillRect(5, hip, 3, 18); ctx.fillRect(-1, hip, 3, 18); }
  else { ctx.fillRect(-5, hip + 10, 3.5, 16); ctx.fillRect(1.5, hip + 10, 3.5, 16); }
  ctx.fillStyle = '#2a2a2a';
  if (sit) { ctx.fillRect(-2, -1.5, 6, 1.5); ctx.fillRect(4, -1.5, 6, 1.5); } else { ctx.fillRect(-6, -1.5, 6, 1.5); ctx.fillRect(1, -1.5, 6, 1.5); }
  // Shorts and top
  ctx.fillStyle = '#3a4a5a';
  if (!sit) ctx.fillRect(-7, hip, 14, 11);
  ctx.fillStyle = f.top;
  ctx.fillRect(-8, hip - 20, 16, 21);
  if (f.floral) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (const [dx, dy] of [[-4, -16], [3, -11], [-2, -6], [4, -18]]) { ctx.beginPath(); ctx.arc(dx, hip + dy + 2, 1.5, 0, Math.PI * 2); ctx.fill(); }
  }
  // Arms: cheering, filming, or by their sides with a little wave
  ctx.strokeStyle = f.skin; ctx.lineWidth = 3; ctx.lineCap = 'round';
  const sh = hip - 17;
  ctx.beginPath();
  if (cheering) { ctx.moveTo(-7, sh); ctx.lineTo(-12, sh - 12); ctx.moveTo(7, sh); ctx.lineTo(12, sh - 12); }
  else if (f.pose === 'phone') {
    ctx.moveTo(-7, sh); ctx.lineTo(-4, sh - 9); ctx.moveTo(7, sh); ctx.lineTo(4, sh - 9);
  } else {
    const wave = Math.sin(time * 5 + f.phase) * 0.35;
    ctx.moveTo(-7, sh); ctx.lineTo(-9, sh + 13); ctx.moveTo(7, sh); ctx.lineTo(7 + Math.cos(-1.3 + wave) * 12, sh + Math.sin(-1.3 + wave) * 12);
  }
  ctx.stroke();
  if (f.pose === 'phone' && !cheering) { ctx.fillStyle = '#1a1a1a'; ctx.fillRect(-4, sh - 17, 8, 10); ctx.fillStyle = '#5fb8ff'; ctx.fillRect(-3, sh - 16, 6, 8); }
  // Head, hair and hat
  const hy = hip - 27;
  ctx.fillStyle = f.skin;
  ctx.beginPath(); ctx.arc(0, hy, 6.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = f.hair;
  ctx.beginPath(); ctx.arc(0, hy - 2, 6.6, Math.PI, Math.PI * 2); ctx.fill();
  if (f.hat === 'akubra') {
    ctx.fillStyle = '#8a5a3b'; ctx.fillRect(-11, hy - 5, 22, 2.5); ctx.fillRect(-6, hy - 11, 12, 7);
    ctx.fillStyle = '#4a2f1d'; ctx.fillRect(-6, hy - 6, 12, 1.5);
  } else if (f.hat === 'cap') {
    ctx.fillStyle = '#c92e37'; ctx.beginPath(); ctx.arc(0, hy - 3, 6.8, Math.PI, Math.PI * 2); ctx.fill(); ctx.fillRect(0, hy - 4, 10, 2);
  } else if (f.hat === 'santa') {
    ctx.fillStyle = '#e23c45'; ctx.beginPath(); ctx.moveTo(-7, hy - 5); ctx.quadraticCurveTo(0, hy - 20, 10, hy - 13); ctx.lineTo(6, hy - 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(-8, hy - 7, 15, 3); ctx.beginPath(); ctx.arc(10, hy - 13, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  if (f.pose !== 'phone' || cheering) {
    ctx.fillStyle = '#1d140c';
    ctx.beginPath(); ctx.arc(-2.2, hy, 0.9, 0, Math.PI * 2); ctx.arc(2.2, hy, 0.9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8a3a2a'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.arc(0, hy + 2, cheering ? 2.6 : 2, 0.3, Math.PI - 0.3); ctx.stroke();
  }
  ctx.restore();
  if (f.sayT > 0) drawBubble(x, y + (hy - 14) * s, f.say, Math.min(1, f.sayT * 4));
}

/** A speech bubble with a little tail, kept inside the screen. */
function drawBubble(x, y, text, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '700 9px "Bricolage Grotesque Variable", system-ui, sans-serif';
  const w = ctx.measureText(text).width + 12;
  const bx = Math.max(4, Math.min(W - w - 4, x - w / 2));
  const by = Math.max(4, y - 16);
  ctx.fillStyle = 'rgba(255,250,240,0.96)';
  ctx.strokeStyle = 'rgba(42,29,18,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(bx, by, w, 15, 7); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 3, by + 15); ctx.lineTo(x, by + 20); ctx.lineTo(x + 3, by + 15); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2a1d12';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + w / 2, by + 8);
  ctx.restore();
}

function drawLolly(l) {
  const p = lollyAt(l, Math.min(l.t, T_FLIGHT));
  const x = sx(p.x);
  const y = groundY(p.z) - p.h * sizeAt(p.z);
  // Shadow on the ground
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(x, groundY(p.z), 4, 1.6, 0, 0, Math.PI * 2); ctx.fill();
  drawLollyShape(x, y, l.c, l.spin + l.t * 12);
}

function drawLollyShape(x, y, c, spin) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.ellipse(0, 0, 4.5, 3.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(-8, -3); ctx.lineTo(-8, 3); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(8, -3); ctx.lineTo(8, 3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillRect(-1.5, -2.5, 1.5, 4);
  ctx.restore();
}

function drawLanded(l) {
  const x = sx(l.x);
  if (x < -20 || x > W + 20) return;
  ctx.globalAlpha = l.gone ? Math.max(0, 1 - l.t / 0.6) : 1;
  drawLollyShape(x, groundY(l.z) - 2, l.c, 0.3);
  ctx.globalAlpha = 1;
}

function drawMagpie(m) {
  const x = sx(m.x);
  const y = groundY(m.z) - m.hNow * sizeAt(m.z);
  const flap = Math.sin(m.t * 18) * 6;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#111';
  ctx.beginPath(); ctx.ellipse(0, 0, 10, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-9, -2, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#9aa0a6';
  ctx.beginPath(); ctx.moveTo(-13, -2); ctx.lineTo(-18, -1); ctx.lineTo(-13, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(-2, -2); ctx.lineTo(8, -8 - flap); ctx.lineTo(10, -2); ctx.closePath(); ctx.fill();
  ctx.fillRect(6, -2, 6, 3);
  if (m.full) drawLollyShape(-17, 1, '#ffb547', 0);
  ctx.restore();
}

function drawAim() {
  if (state !== 'running') return;
  const target = aim || hover;
  const v = target ? throwFor(target) : null;
  if (!v) return;
  if (!aim) ctx.globalAlpha = 0.6; // not pressed: a fainter guide
  const s = santaAt();
  const fake = { x0: s.x, z0: s.z, vx: v.vx + speedNow, vz: v.vz, vh: (0.5 * G * T_FLIGHT * T_FLIGHT - THROW_H) / T_FLIGHT };
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 1; i <= 12; i++) {
    const t = (i / 12) * T_FLIGHT;
    const p = lollyAt(fake, t);
    // Where it'll be over the road (the kids stay put, so the ring sits on the kid it'll reach).
    ctx.beginPath(); ctx.arc(sx(p.x), groundY(p.z) - p.h * sizeAt(p.z), 1.6, 0, Math.PI * 2); ctx.fill();
  }
  const end = landing(v);
  // Light up the kid it'll reach, if any (allowing for them standing still while the truck moves on).
  const { bestKid, bestD } = nearestKid(end);
  const onTarget = bestKid && bestD <= 1;
  if (onTarget) {
    ctx.strokeStyle = 'rgba(255,207,90,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(sx(bestKid.x), groundY(bestKid.z) - 22, 15, 28, 0, 0, Math.PI * 2); ctx.stroke();
  }
  const ex = sx(end.x);
  const ey = groundY(end.z);
  ctx.strokeStyle = onTarget ? '#ffcf5a' : 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(ex, ey, 14 * sizeAt(end.z), 5 * sizeAt(end.z), 0, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 1;
  drawPowerBar(target.sx, Math.min(H - 20, target.sy + 42), powerFor(spotFor(target)));
  ctx.font = '700 9px "Bricolage Grotesque Variable", system-ui, sans-serif';
  ctx.textAlign = 'center';
  if (bags <= 0) { ctx.fillStyle = '#ffb0b4'; ctx.fillText('Out of lollies!', sx(s.x), groundY(s.z) - 120); }
  ctx.globalAlpha = 1;
}

/** The charge bar: a green zone for this throw, red past it, filling while you hold. */
function drawPowerBar(cx, cy, need) {
  const w = 110;
  const h = 14;
  const x0 = Math.max(4, Math.min(W - w - 4, cx - w / 2));
  const at = (v) => x0 + (v / POWER_MAX) * w;
  ctx.fillStyle = 'rgba(8,19,32,0.8)';
  ctx.beginPath(); ctx.roundRect(x0 - 3, cy - 3, w + 6, h + 6, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x0, cy, w, h);
  const hi = Math.min(POWER_MAX, need + ZONE + NEAR);
  ctx.fillStyle = 'rgba(226,60,69,0.55)'; ctx.fillRect(at(hi), cy, x0 + w - at(hi), h);
  ctx.fillStyle = '#f2c230'; ctx.fillRect(at(need - ZONE - NEAR), cy, at(hi) - at(need - ZONE - NEAR), h);
  ctx.fillStyle = '#3fd46a'; ctx.fillRect(at(need - ZONE), cy, at(need + ZONE) - at(need - ZONE), h);
  const power = powerNow();
  if (charge) {
    const d = power - need;
    ctx.fillStyle = d > ZONE + NEAR ? '#ff5a62' : Math.abs(d) <= ZONE ? '#eaffef' : Math.abs(d) <= ZONE + NEAR ? '#fff3b0' : '#c9d2dc';
    ctx.fillRect(x0, cy + 3, at(power) - x0, h - 6);
    ctx.fillStyle = '#fff'; ctx.fillRect(at(power) - 1.5, cy - 3, 3, h + 6);
  }
}

function drawPop(p) {
  // Far side: just below the kids' feet, on the dark road, so it doesn't get lost up among the shops.
  // Near side: above their heads (which is over the road too).
  const far = p.z > LANE_Z;
  const x = Math.max(40, Math.min(W - 40, sx(p.x)));
  const y = far ? groundY(p.z) + 24 - p.t * 10 : groundY(p.z) - (p.h || 44) * sizeAt(p.z) - p.t * 20;
  ctx.globalAlpha = Math.max(0, Math.min(1, (1.5 - p.t) * 3));
  ctx.font = '800 15px "Bricolage Grotesque Variable", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(8,19,32,0.9)';
  ctx.strokeText(p.text, x, y);
  ctx.fillStyle = p.good ? '#ffcf5a' : '#ffb0b4';
  ctx.fillText(p.text, x, y);
  ctx.globalAlpha = 1;
}

new ResizeObserver(resize).observe(stage);
setUp(TOWNS.findIndex((_, i) => unlocked(i) && !(best[i]?.stars >= 3)) === -1 ? 0 : TOWNS.findIndex((_, i) => unlocked(i) && !(best[i]?.stars >= 3)));
showStart();
resize();
