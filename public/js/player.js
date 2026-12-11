// The games leaderboard, from the player's side: the "Add to leaderboard" button and its dialog,
// remembering who you are on this device, and sending new bests up as you play.
//
// Scores always live in this browser first (games-common.js). Joining sends them up under a name
// and gives you a code; the code is how you get back in on another device or after clearing
// your browser. Nothing here is needed to play.
import { h, api } from './dom.js';
import { readBest, saveBest } from './games-common.js';

const PLAYER_KEY = 'player';
// Links to the boards open on the game you're playing
const HERE = { '/games/street': 'street', '/games/dash': 'dash', '/games/firetruck': 'fire' }[location.pathname];
const BOARD_URL = `/games/leaderboard${HERE ? `?game=${HERE}` : ''}`;

/** Who this browser plays as: { name, code }, or null. */
export function currentPlayer() {
  const p = readBest(PLAYER_KEY, null);
  return p && typeof p.name === 'string' && typeof p.code === 'string' ? p : null;
}
function setPlayer(p) {
  if (p) saveBest(PLAYER_KEY, p);
  else { try { localStorage.removeItem(`ldu-game-${PLAYER_KEY}`); } catch { /* blocked */ } }
  for (const fn of listeners) fn(p);
}
const listeners = new Set();
/** Call fn whenever you join, link, rename or leave. */
export function onPlayerChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// ---------- Scores in and out of this browser ----------
/** Every best on this device, in the shape the server takes. */
export function localScores() {
  const out = { street: {}, dash: {}, fire: {} };
  const stars = readBest('street-stars', {});
  const scores = readBest('street-scores', {});
  for (const i of new Set([...Object.keys(stars), ...Object.keys(scores)])) out.street[i] = { stars: stars[i] || 0, score: scores[i] || 0 };
  for (const [i, v] of Object.entries(readBest('dash-levels', {}))) {
    out.dash[i] = { stars: v.stars || 0, score: v.score || 0 };
    if (Number.isFinite(v.time)) out.dash[i].time = Math.round(v.time * 1000) / 1000;
  }
  for (const [i, v] of Object.entries(readBest('fire-best', {}))) out.fire[i] = { stars: v.stars || 0, score: v.score || 0 };
  return out;
}

let applying = false;
/** Keeps the best of this browser's scores and the server's. Returns true if anything here got better. */
function applyScores(server) {
  if (!server) return false;
  let changed = false;
  const up = (a, b) => { if ((b || 0) > (a || 0)) { changed = true; return b; } return a; };
  applying = true;
  try {
    const stars = readBest('street-stars', {});
    const scores = readBest('street-scores', {});
    for (const [i, v] of Object.entries(server.street || {})) { stars[i] = up(stars[i] ?? 0, v.stars); scores[i] = up(scores[i] ?? 0, v.score); }
    const dash = readBest('dash-levels', {});
    for (const [i, v] of Object.entries(server.dash || {})) {
      const d = dash[i] || (changed = true, { stars: 0, score: 0 });
      d.stars = up(d.stars, v.stars);
      d.score = up(d.score, v.score);
      if (Number.isFinite(v.time) && !(d.time <= v.time)) { d.time = v.time; changed = true; }
      dash[i] = d;
    }
    const fire = readBest('fire-best', {});
    for (const [i, v] of Object.entries(server.fire || {})) {
      const f = fire[i] || (changed = true, { stars: 0, score: 0 });
      f.stars = up(f.stars, v.stars);
      f.score = up(f.score, v.score);
      fire[i] = f;
    }
    if (changed) {
      saveBest('street-stars', stars); saveBest('street-scores', scores); saveBest('dash-levels', dash); saveBest('fire-best', fire);
    }
  } finally { applying = false; }
  return changed;
}

// ---------- Keeping the server in step ----------
let syncTimer = null;
export function syncSoon(delay = 1500) {
  if (!currentPlayer()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, delay);
}
export async function syncNow() {
  const p = currentPlayer();
  if (!p) return null;
  try {
    const res = await api('/api/games/sync', { method: 'POST', body: { scores: localScores() }, headers: { 'X-Player-Code': p.code } });
    if (res.name !== p.name) setPlayer({ ...p, name: res.name });
    applyScores(res.scores);
    return res;
  } catch (err) {
    if (err.status === 401) setPlayer(null); // removed from the leaderboard: back to playing on your own
    return null;
  }
}
addEventListener('ldu-scores-saved', (e) => { if (!applying && e.detail?.key !== PLAYER_KEY) syncSoon(); });

// ---------- Site settings: spam check and whether email works ----------
let configLoad = null;
const siteConfig = () => (configLoad ||= api('/api/config').catch(() => ({ turnstileSiteKey: '', emailEnabled: false })));

let turnstileLoad = null;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  turnstileLoad ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve(window.turnstile);
    s.onerror = () => { turnstileLoad = null; s.remove(); reject(new Error('The spam check didn’t load. Check your connection and try again.')); };
    document.head.append(s);
  });
  return turnstileLoad;
}

// ---------- The dialog ----------
let dialog = null;
let turnstileWidget = null;
let turnstileToken = '';

function dropTurnstile() {
  if (turnstileWidget == null) return;
  try { window.turnstile?.remove(turnstileWidget); } catch { /* already gone */ }
  turnstileWidget = null;
  turnstileToken = '';
}

function getDialog() {
  if (dialog) return dialog;
  dialog = h('dialog', { class: 'lb-dialog', 'aria-labelledby': 'lbTitle' });
  dialog.addEventListener('close', () => { dropTurnstile(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // click outside the card
  document.body.append(dialog);
  return dialog;
}

const closeBtn = () => h('button', { class: 'lb-close', type: 'button', 'aria-label': 'Close', onclick: () => dialog.close() }, '×');
const errorLine = () => h('p', { class: 'lb-error', role: 'alert', hidden: true });
function showError(el, err) { el.textContent = err.message || String(err); el.hidden = false; }

/** Opens the dialog: the code view if you've joined, otherwise the join form (or the link form). */
export function openLeaderboardDialog(view, prefill) {
  const d = getDialog();
  const p = currentPlayer();
  const v = view || (p ? 'code' : 'join');
  if (v === 'code' && p) renderCode(d, p);
  else if (v === 'link') renderLink(d, prefill);
  else renderJoin(d);
  if (!d.open) { dispatchEvent(new Event('ldu-dialog-open')); d.showModal(); }
}

/** Put the spam check in `spot` (when the site has one set up). Joining and linking both need it. */
function mountTurnstile(spot, err) {
  siteConfig().then(async (c) => {
    if (!c.turnstileSiteKey) return;
    try {
      const ts = await loadTurnstile();
      if (!spot.isConnected) return;
      turnstileWidget = ts.render(spot, {
        sitekey: c.turnstileSiteKey, theme: 'light', size: 'flexible',
        callback: (t) => { turnstileToken = t; },
        'expired-callback': () => { turnstileToken = ''; },
      });
    } catch (e) { showError(err, e); }
  });
}
/** False (with a message) if the spam check is needed and hasn't been done. */
async function turnstileReady(err) {
  const c = await siteConfig();
  if (c.turnstileSiteKey && !turnstileToken) { showError(err, new Error('Tick the spam check first.')); return false; }
  return true;
}
/** A token only works once: after a failed try, the check has to be done again. */
function resetTurnstile() {
  if (turnstileWidget != null) { try { window.turnstile.reset(turnstileWidget); } catch { /* gone */ } turnstileToken = ''; }
}

function renderJoin(d) {
  dropTurnstile();
  const name = h('input', { class: 'input', id: 'lbName', type: 'text', maxlength: 20, autocomplete: 'nickname', required: true, spellcheck: false, placeholder: 'e.g. Rooftop Rhys' });
  const err = errorLine();
  const spam = h('div', { class: 'lb-turnstile' });
  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Add me');
  const form = h('form', { class: 'lb-form', novalidate: true },
    h('label', { class: 'lb-label', for: 'lbName' }, 'Your name on the leaderboard'),
    name,
    h('p', { class: 'lb-hint' }, '3 to 20 letters, numbers or spaces. Everyone can see it, so don’t use your full name.'),
    spam, err,
    h('div', { class: 'lb-actions' }, submit,
      h('button', { class: 'btn btn-ghost lb-switch', type: 'button', onclick: () => renderLink(d) }, 'I already have a code')));
  d.replaceChildren(h('div', { class: 'lb-card' }, closeBtn(),
    h('h2', { id: 'lbTitle' }, 'Add your scores to the leaderboard'),
    h('p', null, 'Your best scores from this browser go up with your name, and keep updating as you play.'),
    form));

  mountTurnstile(spam, err);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    if (!(await turnstileReady(err))) return;
    submit.disabled = true;
    submit.textContent = 'Adding…';
    try {
      const res = await api('/api/games/players', { method: 'POST', body: { name: name.value.trim(), scores: localScores(), turnstile: turnstileToken || undefined } });
      setPlayer({ name: res.name, code: res.code });
      applyScores(res.scores);
      dropTurnstile();
      renderCode(d, currentPlayer(), true);
    } catch (ex) {
      showError(err, ex);
      submit.disabled = false;
      submit.textContent = 'Add me';
      resetTurnstile();
      if (ex.field !== 'turnstile') name.focus();
    }
  });
  queueMicrotask(() => name.focus());
}

function renderLink(d, prefill = '') {
  dropTurnstile();
  const code = h('input', { class: 'input lb-code-input', id: 'lbCode', type: 'text', maxlength: 24, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, placeholder: 'XXXX-XXXX-XXXX-XXXX', value: prefill });
  const err = errorLine();
  const spam = h('div', { class: 'lb-turnstile' });
  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Link this device');
  const form = h('form', { class: 'lb-form', novalidate: true },
    h('label', { class: 'lb-label', for: 'lbCode' }, 'Your code'),
    code,
    h('p', { class: 'lb-hint' }, 'It’s the 16-character code you copied or emailed yourself when you joined.'),
    spam, err,
    h('div', { class: 'lb-actions' }, submit,
      h('button', { class: 'btn btn-ghost lb-switch', type: 'button', onclick: () => renderJoin(d) }, 'I’m new here')));
  d.replaceChildren(h('div', { class: 'lb-card' }, closeBtn(),
    h('h2', { id: 'lbTitle' }, 'Link this device'),
    h('p', null, 'Type your code to bring your name and scores onto this device. Anything you’ve played here gets added too.'),
    form));
  mountTurnstile(spam, err);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    if (!(await turnstileReady(err))) return;
    submit.disabled = true;
    submit.textContent = 'Linking…';
    try {
      const res = await api('/api/games/link', { method: 'POST', body: { code: code.value, scores: localScores(), turnstile: turnstileToken || undefined } });
      dropTurnstile();
      setPlayer({ name: res.name, code: res.code });
      const changed = applyScores(res.scores);
      renderCode(d, currentPlayer(), false, changed);
    } catch (ex) {
      showError(err, ex);
      submit.disabled = false;
      submit.textContent = 'Link this device';
      resetTurnstile();
      if (ex.field !== 'turnstile') code.focus();
    }
  });
  queueMicrotask(() => code.focus());
}

function renderCode(d, p, justJoined = false, restored = false) {
  const copyBtn = h('button', { class: 'btn lb-copy', type: 'button' }, 'Copy');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(p.code);
      copyBtn.textContent = 'Copied!';
    } catch {
      // No clipboard (old browser or blocked): select it so they can copy it themselves
      const sel = getSelection(); const r = document.createRange(); r.selectNodeContents(codeEl); sel.removeAllRanges(); sel.addRange(r);
      copyBtn.textContent = 'Press Ctrl+C';
    }
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 2200);
  });
  const codeEl = h('code', { class: 'lb-code' }, p.code);

  // Email it to yourself: a button, then the address box once you press it
  const emailArea = h('div', { class: 'lb-email' });
  const emailBtn = h('button', { class: 'btn btn-primary', type: 'button' }, 'Email me the code');
  emailArea.append(emailBtn);
  emailBtn.addEventListener('click', () => {
    const input = h('input', { class: 'input', id: 'lbEmail', type: 'email', autocomplete: 'email', required: true, placeholder: 'you@example.com' });
    const send = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Send');
    const err = errorLine();
    const form = h('form', { class: 'lb-email-form', novalidate: true },
      h('label', { class: 'lb-label', for: 'lbEmail' }, 'Your email'),
      h('div', { class: 'lb-row' }, input, send),
      h('p', { class: 'lb-hint' }, 'We send the code once and don’t keep your address.'),
      err);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.hidden = true;
      send.disabled = true;
      send.textContent = 'Sending…';
      try {
        await api('/api/games/email-code', { method: 'POST', body: { email: input.value.trim() }, headers: { 'X-Player-Code': p.code } });
        emailArea.replaceChildren(h('p', { class: 'lb-sent', role: 'status' }, `Sent to ${input.value.trim()}. Check your junk folder if it isn’t there in a few minutes.`));
      } catch (ex) {
        showError(err, ex);
        send.disabled = false;
        send.textContent = 'Send';
      }
    });
    emailArea.replaceChildren(form);
    input.focus();
  });

  // Less common: change your name, or leave
  const manage = h('details', { class: 'lb-manage' }, h('summary', null, 'Change your name or leave the leaderboard'));
  const newName = h('input', { class: 'input', type: 'text', maxlength: 20, value: p.name, 'aria-label': 'New name' });
  const rename = h('button', { class: 'btn', type: 'submit' }, 'Change name');
  const mErr = errorLine();
  const renameForm = h('form', { class: 'lb-row' }, newName, rename);
  renameForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    mErr.hidden = true;
    try {
      const res = await api('/api/games/me', { method: 'PATCH', body: { name: newName.value.trim() }, headers: { 'X-Player-Code': p.code } });
      setPlayer({ ...p, name: res.name });
      renderCode(d, currentPlayer());
    } catch (ex) { showError(mErr, ex); }
  });
  const leave = h('button', { class: 'btn btn-ghost lb-leave', type: 'button' }, 'Leave the leaderboard');
  leave.addEventListener('click', async () => {
    if (leave.dataset.armed !== '1') {
      leave.dataset.armed = '1';
      leave.textContent = 'Yes, take my name and scores off';
      return;
    }
    try {
      await api('/api/games/me', { method: 'DELETE', headers: { 'X-Player-Code': p.code } });
      setPlayer(null);
      renderJoin(d);
    } catch (ex) { showError(mErr, ex); }
  });
  manage.append(renameForm, h('p', { class: 'lb-hint' }, 'Leaving takes your name and scores off the leaderboard. Your scores stay on this device.'), leave, mErr);

  const intro = justJoined ? `You’re on the leaderboard as ${p.name}!`
    : restored ? `Linked! You’re ${p.name}, and your scores are back on this device.`
    : `You’re on the leaderboard as ${p.name}.`;
  d.replaceChildren(h('div', { class: 'lb-card' }, closeBtn(),
    h('h2', { id: 'lbTitle' }, intro),
    h('p', null, 'This is your code. Keep it somewhere safe: it’s how you get your name and scores back on another device, or if this browser is cleared.'),
    h('div', { class: 'lb-code-box' }, codeEl, copyBtn),
    emailArea,
    h('p', { class: 'lb-more' }, h('a', { href: BOARD_URL }, 'See the leaderboard')),
    manage));
  if (restored && location.pathname !== '/games/leaderboard') {
    // The game on this page loaded the old scores: reload it once the dialog's closed
    d.addEventListener('close', () => location.reload(), { once: true });
  }
}

// ---------- The button ----------
/** Puts the leaderboard button (and a link to the boards) into `container`. */
export function mountLeaderboardButton(container, { link = true } = {}) {
  if (!container) return;
  const btn = h('button', { class: 'btn lb-button', type: 'button' });
  const label = () => {
    const p = currentPlayer();
    btn.replaceChildren(p ? h('span', null, h('span', { class: 'lb-button-small' }, 'Playing as'), ' ', h('strong', null, p.name)) : '★ Add to leaderboard');
  };
  label();
  onPlayerChange(label);
  btn.addEventListener('click', () => openLeaderboardDialog());
  const wrap = h('div', { class: 'lb-mount' }, btn, link ? h('a', { class: 'lb-link', href: BOARD_URL }, 'See the leaderboard') : null);
  container.append(wrap);
}

/** On a finish screen: a nudge to join if you haven't, or a link to the boards if you have. */
export function mountFinishNudge(container) {
  if (!container) return;
  const draw = () => {
    container.replaceChildren(currentPlayer()
      ? h('a', { class: 'lb-link', href: BOARD_URL }, 'Your score’s on the leaderboard. See where you are')
      : h('button', { class: 'btn lb-button', type: 'button', onclick: () => openLeaderboardDialog('join') }, '★ Add your score to the leaderboard'));
  };
  draw();
  onPlayerChange(draw);
}

// Any page can ask for the button with <div data-lb></div>, or the finish nudge with <div data-lb="finish"></div>
for (const el of document.querySelectorAll('[data-lb]')) {
  if (el.dataset.lb === 'finish') mountFinishNudge(el);
  else mountLeaderboardButton(el, { link: el.dataset.lb !== 'nolink' });
}

// A link from the code email: #code=XXXX-... opens the link form with it filled in
const fromHash = /(?:^#|&)code=([0-9A-Za-z-]{16,24})/.exec(location.hash)?.[1];
if (fromHash) {
  history.replaceState(null, '', location.pathname + location.search);
  const p = currentPlayer();
  if (p?.code === fromHash.toUpperCase()) openLeaderboardDialog('code');
  else openLeaderboardDialog('link', fromHash.toUpperCase());
}
