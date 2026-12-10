// A small "Track Santa" link on the lights map through December. The tracker itself is /santa/.
import { h } from './dom.js';
import { buildJourney } from './santa-route.js';

const SLEIGH_ICON = `<svg viewBox="0 0 48 20" aria-hidden="true"><path fill="#e23c45" stroke="#ffcf5a" stroke-width="1" d="M2 6h16c2 0 2 2 2 3l-2 5H7C4 14 2 12 2 9z"/><path fill="none" stroke="#ffcf5a" stroke-width="1.4" stroke-linecap="round" d="M1 17h18c2 0 3-1 4-3M20 9q8-5 14-2"/><path fill="#a26d3f" d="M30 11c1-3 5-4 8-3l3-4 1 1-2 4 4 1-1 2-3 0-1 3h-8z"/><circle cx="45" cy="10" r="1.4" fill="#ff2b2b"/></svg>`;
const HIDE_KEY = 'ldu-santa-link-hidden';

export function santaLink(now = new Date()) {
  if (now.getMonth() !== 11 || now.getDate() > 25) return;
  try { if (sessionStorage.getItem(HIDE_KEY)) return; } catch { /* storage blocked */ }
  const j = buildJourney(now.getFullYear());
  const flying = now >= j.takeoff && now < j.landing;
  const done = now >= j.landing;
  const close = h('button', { class: 'santa-pill-close', type: 'button', 'aria-label': 'Hide' }, '×');
  const pill = h('div', { class: 'santa-pill' },
    h('span', { class: 'santa-pill-icon', 'aria-hidden': 'true' }),
    h('span', { class: 'santa-text' }, flying ? 'Santa is flying right now!' : done ? 'Santa has been!' : 'Santa takes off on Christmas Eve.'),
    h('a', { class: 'btn santa-follow', href: '/santa/' }, flying ? 'Track Santa' : 'Santa Tracker'),
    close);
  pill.querySelector('.santa-pill-icon').innerHTML = SLEIGH_ICON;
  close.addEventListener('click', () => {
    pill.remove();
    try { sessionStorage.setItem(HIDE_KEY, '1'); } catch { /* fine */ }
  });
  document.querySelector('.stage').append(pill);
}
