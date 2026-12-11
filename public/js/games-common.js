// Shared bits for the games pages: the string of lights in the header, the drawings, falling snow,
// and best scores kept on this device.
import { mountFestoon } from './lights.js';
import * as art from './santa-art.js';

export const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function setUpPage() {
  const festoon = document.getElementById('festoon');
  if (festoon) mountFestoon(festoon);
  for (const el of document.querySelectorAll('[data-art]')) {
    const drawing = art[el.dataset.art];
    el.innerHTML = typeof drawing === 'function' ? drawing(el.dataset.color) : drawing;
  }
  snow(document.getElementById('snow'));
}

/** Gentle snow over the page (none for reduced motion). */
function snow(canvas) {
  if (!canvas || REDUCED) return;
  const ctx = canvas.getContext('2d');
  let flakes = [];
  function resize() {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    flakes = Array.from({ length: Math.round(Math.min(60, innerWidth / 20)) }, () => ({
      x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: 1 + Math.random() * 2, v: 0.35 + Math.random() * 0.8, w: Math.random() * 6.3,
    }));
  }
  resize();
  addEventListener('resize', resize);
  (function fall() {
    if (document.visibilityState === 'visible') {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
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

/** Best scores on this device. Storage can be blocked; then nothing is remembered. */
export function readBest(key, fallback = 0) {
  try {
    const raw = localStorage.getItem(`ldu-game-${key}`);
    return raw === null ? fallback : JSON.parse(raw);
  } catch { return fallback; }
}
export function saveBest(key, value) {
  try { localStorage.setItem(`ldu-game-${key}`, JSON.stringify(value)); } catch { /* storage blocked */ }
  // The leaderboard (player.js) listens for this, to send new bests up if you've joined
  dispatchEvent(new CustomEvent('ldu-scores-saved', { detail: { key } }));
}

/**
 * Phones: the game fills the screen and the levels live in a slide-in menu (#menuBtn opens it;
 * #menuClose, the shade, Esc or picking a level closes it). `onOpen` pauses a run.
 */
export function phoneMenu({ onOpen }) {
  const $ = (id) => document.getElementById(id);
  const btn = $('menuBtn');
  if (!btn) return;
  const isOpen = () => document.body.classList.contains('menu-open');
  const setMenu = (open) => {
    document.body.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', String(open));
    $('menuShade').hidden = !open;
    if (open) { onOpen(); $('menuClose').focus(); } else btn.focus();
  };
  btn.addEventListener('click', () => setMenu(true));
  $('menuClose').addEventListener('click', () => setMenu(false));
  $('menuShade').addEventListener('click', () => setMenu(false));
  document.querySelector('.levels, .street-levels')?.addEventListener('click', (e) => { if (isOpen() && e.target.closest('.level-btn')) setMenu(false); });
  // Before the game's own keys, so Esc only closes the menu
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && isOpen()) { e.stopImmediatePropagation(); setMenu(false); } }, true);
}
