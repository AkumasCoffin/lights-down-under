// Sound for the games: short recorded effects (Kenney's CC0 packs, see public/sounds/CREDITS.txt)
// and quiet background music, a public-domain carol played by the browser itself.
//
// Nothing plays until the player has pressed a key or tapped (browsers insist), and both can be
// turned off, separately; the choice is remembered for every game.
const KEY = 'ldu-game-sound';
const prefs = (() => {
  try { return { sfx: true, music: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { sfx: true, music: true }; }
})();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* fine */ } };

let ctx = null;
let sfxBus = null;
let musicBus = null;
function audio() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  sfxBus = ctx.createGain();
  sfxBus.gain.value = prefs.sfx ? 0.8 : 0;
  sfxBus.connect(ctx.destination);
  musicBus = ctx.createGain();
  musicBus.gain.value = 0;
  musicBus.connect(ctx.destination);
  return ctx;
}
// Browsers only let sound start from a key press or tap: wake it up on the first one.
const wake = () => { const c = audio(); if (c && c.state === 'suspended') c.resume(); };
for (const ev of ['pointerdown', 'keydown', 'touchstart']) addEventListener(ev, wake, { capture: true, passive: true });
// Quiet when the tab is in the background.
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend(); else if (wantMusic || prefs.sfx) ctx.resume();
});

// ---------- Effects ----------
const buffers = new Map();
const settings = new Map();
/**
 * Load a game's effects. `sounds` maps a name to { url, volume = 1, vary = 0 } (vary: random pitch
 * spread, so a sound heard a lot doesn't get samey; gap: the least time between two plays, in seconds).
 */
export function loadSounds(sounds) {
  for (const [name, s] of Object.entries(sounds)) {
    settings.set(name, { volume: 1, vary: 0, gap: 0.03, ...s });
    fetch(s.url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((data) => new Promise((resolve, reject) => {
        const c = audio();
        if (!c) return reject(new Error('no audio'));
        c.decodeAudioData(data, resolve, reject);
      }))
      .then((buf) => buffers.set(name, buf))
      .catch(() => { /* a missing sound just doesn't play */ });
  }
}

const lastPlayed = new Map();
/** Play an effect. `opts.volume` and `opts.rate` adjust this one play. */
export function play(name, opts = {}) {
  if (!prefs.sfx || !ctx || ctx.state !== 'running') return;
  const buf = buffers.get(name);
  const s = settings.get(name);
  if (!buf || !s) return;
  const now = ctx.currentTime;
  if (now - (lastPlayed.get(name) ?? -1) < s.gap) return;
  lastPlayed.set(name, now);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * s.vary);
  const g = ctx.createGain();
  g.gain.value = s.volume * (opts.volume ?? 1);
  src.connect(g).connect(sfxBus);
  src.start(now);
}

// ---------- Music: carols, played note by note ----------
// Public-domain tunes (Jingle Bells, 1857; Deck the Halls, traditional), as [note, beats].
// Notes are semitones from middle C; null is a rest.
const C = 0, D = 2, E = 4, F = 5, G = 7, LB = -1;
const TUNES = [
  { bpm: 168, lead: [
    [E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4],
    [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [E, 1], [D, 1], [D, 1], [E, 1], [D, 2], [G, 2],
    [E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4],
    [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [G, 1], [G, 1], [F, 1], [D, 1], [C, 4],
  ], bass: [C, C, C, C, F, C, G, G, C, C, C, C, F, C, G, C] }, // one root per bar of 4 beats
  { bpm: 150, lead: [
    [G, 1.5], [F, 0.5], [E, 1], [D, 1], [C, 1], [D, 1], [E, 1], [C, 1], [D, 0.5], [E, 0.5], [F, 0.5], [D, 0.5], [E, 1.5], [D, 0.5], [C, 1], [LB, 1], [C, 2],
    [G, 1.5], [F, 0.5], [E, 1], [D, 1], [C, 1], [D, 1], [E, 1], [C, 1], [D, 0.5], [E, 0.5], [F, 0.5], [D, 0.5], [E, 1.5], [D, 0.5], [C, 1], [LB, 1], [C, 2],
  ], bass: [C, C, G, C, C, C, G, C] },
];
const hz = (semi) => 261.63 * 2 ** (semi / 12);

let wantMusic = false;
let timer = null;
let tuneAt = 0; // which tune is next
let noise = null;

function bell(t, vol) {
  // A sleigh-bell shake: a short burst of bright noise
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  }
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7000;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(hp).connect(g).connect(musicBus);
  src.start(t);
}

function note(t, freq, dur, type, vol) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(vol * 0.4, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.95);
  o.connect(g).connect(musicBus);
  o.start(t);
  o.stop(t + dur);
}

/** Queue one whole tune from time t; returns when it ends. */
function queueTune(tune, t) {
  const beat = 60 / tune.bpm;
  let at = t;
  for (const [semi, beats] of tune.lead) {
    if (semi !== null) note(at, hz(semi + 12), beats * beat, 'triangle', 0.22);
    at += beats * beat;
  }
  const bars = Math.round((at - t) / (beat * 4));
  for (let b = 0; b < bars; b++) {
    const root = tune.bass[b % tune.bass.length];
    for (let k = 0; k < 4; k++) {
      const bt = t + (b * 4 + k) * beat;
      note(bt, hz(root - 24 + (k % 2 ? 7 : 0)), beat * 0.9, 'square', 0.05);
      bell(bt + beat * 0.5, k % 2 ? 0.05 : 0.08);
    }
  }
  return at;
}

let queuedUntil = 0;
function tick() {
  if (!wantMusic || !ctx) return;
  // Keep about a tune ahead; a short breath between tunes
  if (ctx.currentTime > queuedUntil - 4) {
    const from = Math.max(ctx.currentTime + 0.1, queuedUntil + 1.2);
    queuedUntil = queueTune(TUNES[tuneAt++ % TUNES.length], from);
  }
}

/** Music on (while playing) or off (paused, menus): it fades rather than stopping dead. */
export function music(on) {
  wantMusic = on;
  if (!audio()) return;
  const level = on && prefs.music ? 0.35 : 0;
  musicBus.gain.cancelScheduledValues(ctx.currentTime);
  musicBus.gain.setTargetAtTime(level, ctx.currentTime, on ? 0.4 : 0.15);
  if (on && !timer) {
    // Pick up from a fresh tune after a long pause, rather than mid-phrase
    if (ctx.currentTime > queuedUntil + 2) queuedUntil = 0;
    timer = setInterval(tick, 500);
    tick();
  } else if (!on && timer) {
    clearInterval(timer);
    timer = null;
  }
}

// ---------- The on/off buttons ----------
export const soundOn = () => prefs.sfx;
export const musicOn = () => prefs.music;
export function setSound(on) {
  prefs.sfx = on;
  save();
  if (sfxBus) sfxBus.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.05);
}
export function setMusic(on) {
  prefs.music = on;
  save();
  if (musicBus) musicBus.gain.setTargetAtTime(on && wantMusic ? 0.35 : 0, ctx.currentTime, 0.1);
}

/** Wire up a pair of buttons (aria-pressed shows on/off) to the sound and music settings. */
export function soundButtons(sfxBtn, musicBtn) {
  const show = () => {
    sfxBtn.setAttribute('aria-pressed', String(prefs.sfx));
    sfxBtn.title = prefs.sfx ? 'Sound effects on' : 'Sound effects off';
    musicBtn.setAttribute('aria-pressed', String(prefs.music));
    musicBtn.title = prefs.music ? 'Music on' : 'Music off';
  };
  sfxBtn.addEventListener('click', (e) => { e.currentTarget.blur(); setSound(!prefs.sfx); show(); });
  musicBtn.addEventListener('click', (e) => { e.currentTarget.blur(); setMusic(!prefs.music); show(); });
  show();
}
