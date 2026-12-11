import { h, api } from './dom.js';
import { mountFestoon } from './lights.js';
import { photoEl } from './photo.js';
import { detailSections, addressText } from './details.js';
import { mdBlock } from './md.js';

mountFestoon(document.getElementById('festoon'));

const main = document.getElementById('main');
const userBox = document.getElementById('userBox');
const userEmail = document.getElementById('userEmail');
const logoutBtn = document.getElementById('logoutBtn');

const VIEWS = [
  { id: 'pending', label: 'Waiting for review' },
  { id: 'reported', label: 'Reported' },
  { id: 'edited', label: 'Edited by owner' },
  { id: 'approved', label: 'On the map' },
  { id: 'rejected', label: 'Taken down' },
  { id: 'streets', label: 'Light streets' },
  { id: 'players', label: 'Game players' },
  { id: 'settings', label: 'Accounts' },
];

const state = { user: null, view: 'pending', season: null, summary: null, form: null };
api('/api/config').then((c) => { state.form = c.form; }).catch(() => {});

const rtf = new Intl.RelativeTimeFormat('en-AU', { numeric: 'auto' });
function ago(ms) {
  const diff = (ms - Date.now()) / 1000;
  const units = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, secs] of units) {
    if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit);
  }
  return 'just now';
}

function placeText(d) {
  return addressText(d) || 'Location not identified';
}

// ---------- Auth ----------
function renderLogin(message) {
  userBox.hidden = true;
  const email = h('input', { class: 'input', type: 'email', name: 'email', autocomplete: 'username', required: true });
  const password = h('input', { class: 'input', type: 'password', name: 'password', autocomplete: 'current-password', required: true });
  const notice = h('p', { class: `notice${message ? ' is-error' : ''}`, 'aria-live': 'polite' }, message || '');
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Log in');
  const form = h('form', { class: 'login' },
    h('h1', null, 'Log in to moderate'),
    h('label', { class: 'field' }, h('span', null, 'Email'), email),
    h('label', { class: 'field' }, h('span', null, 'Password'), password),
    btn,
    notice,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    notice.textContent = '';
    try {
      const { user } = await api('/api/auth/login', { method: 'POST', body: { email: email.value, password: password.value } });
      state.user = user;
      start();
    } catch (err) {
      notice.textContent = err.message;
      notice.className = 'notice is-error';
      btn.disabled = false;
      password.select();
    }
  });
  main.replaceChildren(form);
  email.focus();
}

logoutBtn.addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  state.user = null;
  renderLogin();
});

async function guarded(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err.status === 401) {
      state.user = null;
      renderLogin('Your session ended. Log in again.');
      return undefined;
    }
    throw err;
  }
}

// ---------- Shell ----------
const toolbar = h('div', { class: 'toolbar' });
const content = h('div');

async function start() {
  userBox.hidden = false;
  userEmail.textContent = `${state.user.email}${state.user.role === 'owner' ? ' (owner)' : ''}`;
  main.replaceChildren(toolbar, content);
  await refresh();
}

async function refresh() {
  const summary = await guarded(() => api(`/api/admin/summary${state.season ? `?season=${state.season}` : ''}`));
  if (!summary) return;
  state.summary = summary;
  state.season ??= summary.currentSeason;
  renderToolbar();
  await renderView();
}

function renderToolbar() {
  const { counts, seasons, currentSeason } = state.summary;
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, VIEWS.map((v) => {
    const n = counts[v.id];
    return h('button', {
      class: 'tab',
      type: 'button',
      role: 'tab',
      dataset: { view: v.id },
      'aria-selected': String(state.view === v.id),
      onclick: () => { state.view = v.id; renderToolbar(); renderView(); },
    }, v.label, n !== undefined ? h('span', { class: `count${n ? ' has' : ''}` }, n) : null);
  }));

  const seasonSelect = h('select', {
    'aria-label': 'Season',
    onchange: (e) => { state.season = Number(e.target.value); refresh(); },
  }, seasons.map((s) => h('option', { value: s, selected: s === state.season }, `Christmas ${s}${s === currentSeason ? ' (this season)' : ''}`)));

  toolbar.replaceChildren(...[tabs, h('span', { class: 'spacer' }), state.view === 'settings' ? null : seasonSelect].filter(Boolean));
}

async function renderView() {
  if (state.view === 'settings') return renderSettings();
  if (state.view === 'streets') return renderStreets();
  if (state.view === 'players') return renderPlayers();
  // Tabs can be switched while this loads: only the latest choice gets drawn, with its own buttons.
  const { view, season } = state;
  const stale = () => state.view !== view || state.season !== season;
  content.replaceChildren(h('p', { class: 'notice' }, 'Loading…'));
  let data;
  try {
    data = await guarded(() => api(`/api/admin/displays?view=${view}&season=${season}`));
  } catch (err) {
    if (!stale()) content.replaceChildren(h('p', { class: 'notice is-error' }, `Couldn’t load this list: ${err.message}`));
    return;
  }
  if (!data || stale()) return;
  if (!data.displays.length) {
    const empty = {
      pending: 'Nothing waiting for review. New submissions will appear here.',
      reported: 'No reports. Displays people flag will appear here.',
      edited: 'No owner edits to check.',
      approved: 'No displays on the map for this season yet.',
      rejected: 'Nothing has been taken down this season.',
    }[view];
    content.replaceChildren(h('p', { class: 'empty-state' }, empty));
    return;
  }
  content.replaceChildren(h('div', { class: 'queue' }, data.displays.map((d) => reviewCard(d, view))));
}

// ---------- Games leaderboard players ----------
async function renderPlayers(q = '') {
  const data = await guarded(() => api(`/api/admin/game-players?q=${encodeURIComponent(q)}`));
  if (!data || state.view !== 'players') return;
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Find a name', value: q, 'aria-label': 'Find a player by name' });
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => renderPlayers(search.value.trim()).then(() => { const s = content.querySelector('input[type=search]'); s?.focus(); s?.setSelectionRange(s.value.length, s.value.length); }), 300); });
  const list = data.players.length ? h('ul', { class: 'user-list' }, data.players.map((p) => {
    const notice = h('span', { class: 'notice', 'aria-live': 'polite' });
    const act = (label, body, confirmText) => {
      const b = h('button', { class: 'btn btn-ghost', type: 'button' }, label);
      b.addEventListener('click', async () => {
        if (confirmText && b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = confirmText; b.className = 'btn btn-confirm'; return; }
        try {
          await guarded(() => (body === 'delete'
            ? api(`/api/admin/game-players/${p.id}`, { method: 'DELETE' })
            : api(`/api/admin/game-players/${p.id}`, { method: 'PATCH', body })));
          renderPlayers(search.value.trim());
        } catch (err) { notice.textContent = err.message; }
      });
      return b;
    };
    return h('li', null,
      h('div', { class: 'who' }, h('strong', null, p.name, p.hidden ? ' (hidden)' : ''),
        h('span', null, `Stars: Street ${p.stars.street}, Dash ${p.stars.dash}, Fire Truck ${p.stars.fire}. Joined ${ago(p.createdAt)}, last played ${ago(p.seenAt)}`)),
      h('div', { class: 'row-actions' },
        act(p.hidden ? 'Show on boards' : 'Hide from boards', { hidden: !p.hidden }),
        act('Reset scores', { resetScores: true }, 'Confirm reset'),
        h('span', { class: 'btn-danger' }, act('Remove', 'delete', 'Confirm remove')),
        notice));
  })) : h('p', { class: 'empty-state' }, q ? 'No players match that name.' : 'No one has joined the games leaderboard yet.');
  content.replaceChildren(h('section', { class: 'card' },
    h('h2', null, 'Game players'),
    h('p', null, `${data.total} on the games leaderboard. Hide a rude name or silly score from the boards, reset someone’s scores, or remove them altogether. Hidden players can still play; they just don’t show.`),
    search, list));
}

// ---------- Light streets ----------
const COORDS = /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{2,3}\.\d+)\s*$/;

async function renderStreets() {
  const { season } = state;
  content.replaceChildren(h('p', { class: 'notice' }, 'Loading…'));
  let data;
  try {
    data = await guarded(() => api(`/api/admin/streets?season=${season}`));
  } catch (err) {
    if (state.view === 'streets') content.replaceChildren(h('p', { class: 'notice is-error' }, `Couldn’t load light streets: ${err.message}`));
    return;
  }
  if (!data || state.view !== 'streets' || state.season !== season) return;
  const isCurrent = data.season === data.currentSeason;

  const name = h('input', { class: 'input', maxlength: 80, required: true, placeholder: 'e.g. Maple Street' });
  const suburb = h('input', { class: 'input', maxlength: 60, required: true, placeholder: 'e.g. Greystanes' });
  const st = h('select', { class: 'input' }, (state.form?.states || ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT']).map((x) => h('option', { value: x, selected: x === (state.lastStreetState || 'NSW') }, x)));
  const note = h('input', { class: 'input', maxlength: 200, placeholder: 'e.g. Both sides, best from 8:30pm' });
  const coords = h('input', { class: 'input', placeholder: '-33.8231, 150.9447', inputmode: 'decimal' });
  const coordsField = h('label', { class: 'field', hidden: true },
    h('span', null, 'Where is it?'),
    h('small', null, 'OpenStreetMap doesn’t have this street, so place it yourself. In Google Maps, right-click the middle of the street and click the numbers at the top of the menu to copy them, then paste them here.'),
    coords);
  const notice = h('p', { class: 'notice', 'aria-live': 'polite' });
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Mark this street');
  const form = h('form', { class: 'street-form' },
    h('div', { class: 'street-form-row' },
      h('label', { class: 'field' }, h('span', null, 'Street'), name),
      h('label', { class: 'field' }, h('span', null, 'Suburb or town'), suburb),
      h('label', { class: 'field field-state' }, h('span', null, 'State'), st)),
    h('label', { class: 'field' }, h('span', null, 'Note for visitors', h('em', { class: 'optional' }, ' optional')), note),
    coordsField,
    h('div', { class: 'review-actions', style: 'padding: 0' }, save),
    notice);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    notice.className = 'notice';
    notice.textContent = '';
    const body = { name: name.value.trim(), suburb: suburb.value.trim(), state: st.value, note: note.value.trim() };
    if (!coordsField.hidden && coords.value.trim()) {
      const m = COORDS.exec(coords.value);
      if (!m) {
        notice.textContent = 'Paste the coordinates as two numbers, like -33.8231, 150.9447.';
        notice.className = 'notice is-error';
        return;
      }
      body.lat = Number(m[1]);
      body.lng = Number(m[2]);
    }
    save.disabled = true;
    save.textContent = 'Looking it up…';
    try {
      const added = await guarded(() => api('/api/admin/streets', { method: 'POST', body }));
      if (!added) return;
      state.lastStreetState = st.value;
      await refresh();
      content.querySelector('.street-form-done')?.remove();
      content.prepend(h('p', { class: 'notice is-ok street-form-done' }, `${added.name}, ${added.suburb} is now a light street.`));
    } catch (err) {
      notice.textContent = err.message;
      notice.className = 'notice is-error';
      if (/Couldn’t find/.test(err.message)) {
        coordsField.hidden = false;
        notice.textContent += ' If the spelling is right, place it with coordinates below.';
      }
      save.disabled = false;
      save.textContent = 'Mark this street';
    }
  });

  const nearly = data.nearly.length ? h('section', { class: 'street-suggest' },
    h('h3', null, 'Streets with a few listed houses'),
    h('p', { class: 'meta' }, `Streets become light streets on their own once ${data.autoMin} displays on them are approved. These are close:`),
    h('ul', null, data.nearly.map((n) => h('li', null,
      `${n.name}, ${n.suburb} ${n.state}: ${n.count} displays `,
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { name.value = n.name; suburb.value = n.suburb; st.value = n.state; name.focus(); } }, 'Mark it now'))))) : null;

  const groups = new Map();
  for (const s of data.streets) {
    const k = `${s.suburb}, ${s.state}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const list = data.streets.length
    ? [...groups].map(([area, streets]) => h('section', { class: 'street-group' },
      h('h3', null, area, h('span', { class: 'meta' }, ` ${streets.length} ${streets.length === 1 ? 'street' : 'streets'}`)),
      h('ul', { class: 'street-admin-list' }, streets.map((s) => streetItem(s, isCurrent)))))
    : [h('p', { class: 'empty-state' }, isCurrent ? 'No light streets yet. Mark one above, or they’ll appear on their own as displays on the same street are approved.' : 'No light streets that season.')];

  content.replaceChildren(...[
    isCurrent ? h('section', { class: 'street-add' },
      h('h2', null, 'Mark a light street'),
      h('p', { class: 'meta' }, 'For streets where lots of houses are lit up, without listing each house. It shows on the map as a string of lights along the street, and on the suburb page.'),
      form) : null,
    nearly,
    ...list,
  ].filter(Boolean));
}

function streetItem(s, isCurrent) {
  const li = h('li', { class: 'street-admin' });
  const noteEl = h('span', { class: 'street-admin-note' }, s.note || 'No note');
  const actions = h('span', { class: 'street-admin-actions' });
  const show = () => {
    actions.replaceChildren(...[
      isCurrent ? h('a', { class: 'btn btn-ghost', href: `/?s=${s.id}`, target: '_blank', rel: 'noopener' }, 'See it on the map') : null,
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: editNote }, s.note ? 'Edit note' : 'Add a note'),
      !isCurrent && s.kind === 'manual' ? h('button', { class: 'btn btn-approve', type: 'button', onclick: relist }, 'Put on this season’s map') : null,
      s.kind === 'manual' ? removeBtn() : null].filter(Boolean));
  };
  function editNote() {
    const input = h('input', { class: 'input', maxlength: 200, value: s.note });
    const ok = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save');
    const cancel = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { f.replaceWith(noteEl); show(); } }, 'Cancel');
    const f = h('form', { class: 'street-note-form' }, input, ok, cancel);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      ok.disabled = true;
      try {
        const updated = await guarded(() => api(`/api/admin/streets/${s.id}`, { method: 'PATCH', body: { note: input.value.trim() } }));
        if (!updated) return;
        s.note = updated.note;
        noteEl.textContent = s.note || 'No note';
        f.replaceWith(noteEl);
        show();
      } catch (err) {
        alertIn(li, err.message);
        ok.disabled = false;
      }
    });
    noteEl.replaceWith(f);
    actions.replaceChildren();
    input.focus();
  }
  async function relist() {
    try {
      await guarded(() => api(`/api/admin/streets/${s.id}`, { method: 'PATCH', body: { relist: true } }));
      li.replaceWith(h('li', { class: 'empty-state' }, `${s.name} is on this season’s map.`));
    } catch (err) {
      alertIn(li, err.message);
    }
  }
  function removeBtn() {
    const b = h('button', { class: 'btn btn-ghost btn-danger-text', type: 'button' }, 'Remove');
    let armed = false;
    b.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        b.textContent = 'Click again to remove';
        setTimeout(() => { armed = false; b.textContent = 'Remove'; }, 4000);
        return;
      }
      try {
        await guarded(() => api(`/api/admin/streets/${s.id}`, { method: 'DELETE' }));
        li.replaceWith(h('li', { class: 'empty-state' }, `${s.name} is no longer a light street.`));
        refreshCounts();
      } catch (err) {
        alertIn(li, err.message);
      }
    });
    return b;
  }
  li.append(
    h('span', { class: 'street-admin-text' },
      h('strong', null, s.name),
      h('span', { class: 'meta' }, s.kind === 'auto'
        ? `Found automatically: ${s.displayIds.length} listed displays`
        : `Marked by a moderator${s.displayIds.length ? `, ${s.displayIds.length} listed ${s.displayIds.length === 1 ? 'display' : 'displays'}` : ''}${s.lines.length ? '' : '. Placed by hand'}`),
      noteEl),
    actions);
  show();
  return li;
}

// ---------- Review cards ----------
function reviewCard(d, view) {
  const card = h('article', { class: 'review' });
  const isOldSeason = d.season !== state.summary.currentSeason;

  async function act(body, doneMessage) {
    card.classList.add('is-busy');
    try {
      await guarded(() => api(`/api/admin/displays/${d.id}`, { method: 'PATCH', body }));
      card.replaceWith(h('p', { class: 'empty-state' }, doneMessage));
      refreshCounts();
    } catch (err) {
      card.classList.remove('is-busy');
      alertIn(card, err.message);
    }
  }

  const deleteBtn = h('button', { class: 'btn btn-ghost btn-danger', type: 'button' }, 'Delete');
  let armed = false;
  deleteBtn.addEventListener('click', async () => {
    if (!armed) {
      armed = true;
      deleteBtn.textContent = 'Confirm delete';
      deleteBtn.className = 'btn btn-confirm';
      setTimeout(() => {
        if (!deleteBtn.isConnected) return;
        armed = false;
        deleteBtn.textContent = 'Delete';
        deleteBtn.className = 'btn btn-ghost btn-danger';
      }, 4000);
      return;
    }
    card.classList.add('is-busy');
    try {
      await guarded(() => api(`/api/admin/displays/${d.id}`, { method: 'DELETE' }));
      card.replaceWith(h('p', { class: 'empty-state' }, `Deleted “${d.title}” and its photo.`));
      refreshCounts();
    } catch (err) {
      card.classList.remove('is-busy');
      alertIn(card, err.message);
    }
  });

  const editBtn = h('button', { class: 'btn', type: 'button', onclick: () => startEdit() }, 'Edit');
  const buttons = {
    approve: h('button', { class: 'btn btn-approve', type: 'button', onclick: () => act({ status: 'approved' }, `“${d.title}” is now on the map.`) }, 'Approve'),
    reject: h('button', { class: 'btn', type: 'button', onclick: () => act({ status: 'rejected' }, `“${d.title}” was taken down.`) }, view === 'pending' ? 'Reject' : 'Take down'),
    keep: h('button', { class: 'btn btn-approve', type: 'button', onclick: () => act({ clearReports: true }, `Reports on “${d.title}” were dismissed.`) }, 'Keep on map'),
    seen: h('button', { class: 'btn btn-approve', type: 'button', onclick: () => act({ clearEdited: true }, `Checked the changes to “${d.title}”.`) }, 'Looks fine'),
    relist: h('button', { class: 'btn btn-approve', type: 'button', onclick: () => act({ relist: true }, `“${d.title}” is on this season’s map.`) }, 'Put on this season’s map'),
  };

  const actionSets = {
    pending: [buttons.approve, buttons.reject, editBtn, deleteBtn],
    reported: [buttons.keep, buttons.reject, editBtn, deleteBtn],
    edited: [buttons.seen, buttons.reject, editBtn, deleteBtn],
    approved: [isOldSeason ? buttons.relist : null, buttons.reject, editBtn, deleteBtn],
    rejected: [isOldSeason ? buttons.relist : buttons.approve, editBtn, deleteBtn],
  };

  const titleEl = h('h3', null, d.title);
  const descEl = d.description ? mdBlock(d.description) : null;
  const osm = `https://www.openstreetmap.org/?mlat=${d.lat}&mlon=${d.lng}#map=19/${d.lat}/${d.lng}`;
  const body = h('div', { class: 'review-body' },
    titleEl,
    h('p', { class: 'meta' }, placeText(d), ' – ', h('a', { href: osm, target: '_blank', rel: 'noopener' }, 'see the location')),
    h('div', { class: 'review-details' }, detailSections(d, state.form)),
    descEl ? h('div', { class: 'detail-block' }, h('h3', null, 'More info'), descEl) : null,
    h('p', { class: 'meta' }, `Submitted ${ago(d.createdAt)}`, d.reviewedBy ? `, reviewed by ${d.reviewedBy}` : '', d.rating?.count ? `. Rated ${d.rating.avg.toFixed(1)} from ${d.rating.count} ${d.rating.count === 1 ? 'rating' : 'ratings'}` : '',
      d.visits ? `. ${d.visits} ${d.visits === 1 ? 'person has' : 'people have'} been` : '',
      d.editedAt ? `. Owner edited it ${ago(d.editedAt)}` : '',
      d.ownerCanEdit ? '. The owner has an edit link' : ''),
    d.reports?.length ? h('ul', { class: 'reports' }, d.reports.map((r) => h('li', null, r.reason, r.note ? h('small', null, `“${r.note}”`) : null, h('small', null, ago(r.createdAt))))) : null,
  );
  const actions = h('div', { class: 'review-actions' }, actionSets[view]);

  card.append(photoEl(d.photo, 'preview', { alt: d.title, zoomable: true }), body, actions);

  function startEdit() {
    const t = h('input', { class: 'input', value: d.title, maxlength: 80, required: true });
    const st = h('input', { class: 'input', value: d.street || '', maxlength: 120 });
    const ds = h('textarea', { class: 'input', maxlength: 600, rows: 4 });
    ds.value = d.description;
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save changes');
    const cancel = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Cancel');
    const notice = h('p', { class: 'notice', 'aria-live': 'polite' });
    const form = h('form', { class: 'edit-form' },
      h('label', { class: 'field' }, h('span', null, 'Name'), t),
      h('label', { class: 'field' }, h('span', null, 'Street address'), st),
      h('label', { class: 'field' }, h('span', null, 'Details'), ds),
      h('div', { class: 'review-actions', style: 'padding: 0' }, save, cancel),
      notice);
    const restore = () => { form.replaceWith(body); actions.hidden = false; };
    cancel.addEventListener('click', restore);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      save.disabled = true;
      try {
        const updated = await guarded(() => api(`/api/admin/displays/${d.id}`, { method: 'PATCH', body: { title: t.value.trim(), description: ds.value.trim(), ...(st.value.trim().length >= 3 ? { street: st.value.trim() } : {}) } }));
        if (!updated) return;
        Object.assign(d, updated);
        card.replaceWith(reviewCard(d));
      } catch (err) {
        notice.textContent = err.message;
        notice.className = 'notice is-error';
        save.disabled = false;
      }
    });
    body.replaceWith(form);
    actions.hidden = true;
    t.focus();
  }

  return card;
}

function alertIn(card, message) {
  card.querySelector('.card-error')?.remove();
  card.querySelector('.review-body').append(h('p', { class: 'notice is-error card-error' }, message));
}

async function refreshCounts() {
  const summary = await guarded(() => api(`/api/admin/summary?season=${state.season}`)).catch(() => null);
  if (!summary) return;
  state.summary = summary;
  renderToolbar();
}

// ---------- Settings ----------
async function renderSettings() {
  content.replaceChildren(h('div', { class: 'settings' }, passwordCard(), state.user.role === 'owner' ? await usersCard() : null));
}

function passwordCard() {
  const current = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const next = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', minlength: 10, required: true });
  const notice = h('p', { class: 'notice', 'aria-live': 'polite' });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Change password');
  const form = h('form', { class: 'card' },
    h('h2', null, 'Your password'),
    h('p', null, 'Changing it signs you out everywhere else.'),
    h('label', { class: 'field' }, h('span', null, 'Current password'), current),
    h('label', { class: 'field' }, h('span', null, 'New password'), h('small', null, 'At least 10 characters'), next),
    btn, notice);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    try {
      await guarded(() => api('/api/auth/password', { method: 'POST', body: { currentPassword: current.value, newPassword: next.value } }));
      notice.textContent = 'Password changed.';
      notice.className = 'notice is-ok';
      form.reset();
    } catch (err) {
      notice.textContent = err.message;
      notice.className = 'notice is-error';
    } finally {
      btn.disabled = false;
    }
  });
  return form;
}

async function usersCard() {
  const data = await guarded(() => api('/api/admin/users'));
  if (!data) return null;
  const list = h('ul', { class: 'user-list' }, data.users.map((u) => {
    const isMe = u.id === state.user.id;
    const remove = isMe ? null : h('button', { class: 'btn btn-ghost btn-danger', type: 'button' }, 'Remove');
    remove?.addEventListener('click', async () => {
      if (remove.dataset.armed !== '1') {
        remove.dataset.armed = '1';
        remove.textContent = 'Confirm remove';
        remove.className = 'btn btn-confirm';
        return;
      }
      try {
        await guarded(() => api(`/api/admin/users/${u.id}`, { method: 'DELETE' }));
        renderSettings();
      } catch (err) {
        remove.textContent = err.message;
      }
    });
    return h('li', null,
      h('div', { class: 'who' }, h('strong', null, u.email), h('span', null,
        `${u.role === 'owner' ? 'Owner' : 'Moderator'}${isMe ? ' (you)' : ''}, last login ${u.lastLoginAt ? ago(u.lastLoginAt) : 'never'}`)),
      remove);
  }));

  const email = h('input', { class: 'input', type: 'email', required: true, autocomplete: 'off' });
  const password = h('input', { class: 'input', type: 'text', required: true, minlength: 10, autocomplete: 'off' });
  const role = h('select', { class: 'input' },
    h('option', { value: 'moderator' }, 'Moderator: reviews displays'),
    h('option', { value: 'owner' }, 'Owner: also manages accounts'));
  const notice = h('p', { class: 'notice', 'aria-live': 'polite' });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Add account');
  const form = h('form', { class: 'inline-fields' },
    h('h3', null, 'Add an account'),
    h('label', { class: 'field' }, h('span', null, 'Email'), email),
    h('label', { class: 'field' }, h('span', null, 'Starting password'), h('small', null, 'At least 10 characters. Share it privately; they can change it after logging in.'), password),
    h('label', { class: 'field' }, h('span', null, 'Role'), role),
    btn, notice);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    try {
      await guarded(() => api('/api/admin/users', { method: 'POST', body: { email: email.value.trim(), password: password.value, role: role.value } }));
      renderSettings();
    } catch (err) {
      notice.textContent = err.message;
      notice.className = 'notice is-error';
      btn.disabled = false;
    }
  });

  return h('section', { class: 'card' }, h('h2', null, 'Accounts'), h('p', null, 'Who can moderate the map.'), list, form);
}

// ---------- Boot ----------
try {
  const { user } = await api('/api/auth/me');
  state.user = user;
  start();
} catch {
  renderLogin();
}
