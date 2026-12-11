// The leaderboard page: a board per game, and one per level, ranked by stars and then score.
import { h, api } from './dom.js';
import { setUpPage } from './games-common.js';
import { currentPlayer, onPlayerChange, syncNow } from './player.js';

setUpPage();

const GAMES = [
  { id: 'street', name: 'Light Up the Street', href: '/games/street' },
  { id: 'dash', name: 'Summer Christmas Dash', href: '/games/dash' },
  { id: 'fire', name: 'Santa’s Fire Truck Run', href: '/games/firetruck' },
];
const $ = (id) => document.getElementById(id);
const fromUrl = new URLSearchParams(location.search).get('game');
let game = GAMES.some((g) => g.id === fromUrl) ? fromUrl : 'dash';
const levelFromUrl = new URLSearchParams(location.search).get('level');
let level = levelFromUrl != null && /^\d+$/.test(levelFromUrl) ? Number(levelFromUrl) : null;
const setUrl = () => history.replaceState(null, '', `?game=${game}${level != null ? `&level=${level}` : ''}`);

function renderTabs() {
  $('games').replaceChildren(...GAMES.map((g) => {
    const b = h('button', { type: 'button', class: `lb-game${g.id === game ? ' is-current' : ''}`, 'aria-pressed': String(g.id === game) }, g.name);
    b.addEventListener('click', () => {
      game = g.id;
      level = null;
      setUrl();
      renderTabs();
      load();
    });
    return b;
  }));
}

const fmt = (n) => Number(n).toLocaleString('en-AU');
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
function row(r, max, withTime) {
  return h('tr', { class: r.me ? 'is-me' : '' },
    h('td', { class: 'lb-rank' }, r.rank <= 3 ? h('span', { class: `lb-medal lb-medal--${r.rank}`, 'aria-label': `${r.rank}` }, r.rank) : r.rank),
    h('td', { class: 'lb-name' }, r.name, r.me ? h('span', { class: 'lb-you' }, 'You') : null),
    h('td', { class: 'lb-stars' }, h('span', { 'aria-hidden': 'true' }, '★ '), fmt(r.stars), h('span', { class: 'lb-of' }, ` / ${max}`)),
    h('td', { class: 'lb-score' }, fmt(r.score)),
    withTime ? h('td', { class: 'lb-time' }, r.time != null ? clock(r.time) : '–') : null);
}

/** Whole game, or one level: a row of buttons under the game's name. */
function levelPicker(names) {
  const pick = (value, label) => {
    const on = value === level;
    const b = h('button', { type: 'button', class: `lb-level${on ? ' is-current' : ''}`, 'aria-pressed': String(on) }, label);
    b.addEventListener('click', () => {
      level = value;
      setUrl();
      load();
    });
    return b;
  };
  return h('div', { class: 'lb-levels', role: 'group', 'aria-label': 'Which board' },
    pick(null, 'Whole game'), ...names.map((n, i) => pick(i, n)));
}

let loading = 0;
async function load() {
  const mine = ++loading;
  const g = GAMES.find((x) => x.id === game);
  const p = currentPlayer();
  let data;
  try {
    // (&me=1 keeps your board apart from the shared one in the browser's cache)
    data = await api(`/api/games/leaderboard?game=${game}${level != null ? `&level=${level}` : ''}${p ? '&me=1' : ''}`, { headers: p ? { 'X-Player-Code': p.code } : {} });
  } catch (err) {
    if (mine === loading) $('board').replaceChildren(h('p', { class: 'lb-empty' }, `Couldn’t load the leaderboard: ${err.message}`));
    return;
  }
  if (mine !== loading) return;
  const head = h('div', { class: 'lb-board-head' },
    h('h2', null, data.levelName ? h('span', null, h('span', { class: 'lb-game-small' }, g.name), data.levelName) : g.name),
    h('p', null, data.players === 1 ? '1 player' : `${fmt(data.players)} players`),
    h('a', { class: 'btn', href: g.href }, `Play ${g.name}`));
  const picker = levelPicker(data.levels || []);
  if (!data.rows.length) {
    $('board').replaceChildren(head, picker, h('p', { class: 'lb-empty' }, level != null
      ? 'No one’s on this level’s board yet. Finish it, then add your name to be the first.'
      : 'No one’s on this board yet. Play a level, then add your name to be the first.'));
    return;
  }
  const withTime = level != null && data.rows.some((r) => r.time != null);
  const cols = withTime ? 5 : 4;
  const body = h('tbody', null, data.rows.map((r) => row(r, data.maxStars, withTime)));
  // You, if you're further down than the top of the board
  if (data.me && !data.rows.some((r) => r.me)) body.append(h('tr', { class: 'lb-gap', 'aria-hidden': 'true' }, h('td', { colspan: cols }, '⋯')), row(data.me, data.maxStars, withTime));
  const table = h('table', { class: 'lb-table' },
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, '#'), h('th', { scope: 'col' }, 'Name'), h('th', { scope: 'col' }, 'Stars'), h('th', { scope: 'col' }, 'Score'),
      withTime ? h('th', { scope: 'col' }, 'Time') : null)),
    body);
  const note = !p ? h('p', { class: 'lb-note' }, 'Not on here? Your scores are saved on this device. Press “Add to leaderboard” to put them up.')
    : !data.me ? h('p', { class: 'lb-note' }, level != null ? `You’re in as ${p.name}, but haven’t finished this level yet.` : `You’re in as ${p.name}, but haven’t got a star in this one yet.`) : null;
  $('board').replaceChildren(...[head, picker, h('div', { class: 'lb-table-wrap' }, table), note].filter(Boolean));
}

renderTabs();
load();
// Bring this device's latest bests up (and the other devices' down), then show the board again
if (currentPlayer()) syncNow().then(load);
onPlayerChange(() => load());
