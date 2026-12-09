import { h, api, icon } from './dom.js';
import { mountFestoon, bulbMarkup, colorFor } from './lights.js';
import { photoEl } from './photo.js';

const AU_BOUNDS = [[-43.7, 113.2], [-10.6, 153.7]];
const LIST_LIMIT = 50;
const DESKTOP = window.matchMedia('(min-width: 860px)');
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
const LOCALITY_KINDS = new Set(['suburb', 'town', 'city', 'village', 'hamlet', 'municipality', 'neighbourhood', 'quarter', 'postcode', 'city_district', 'locality']);

const $ = (id) => document.getElementById(id);
const els = {
  stage: document.querySelector('.stage'),
  panel: $('panel'),
  panelBody: $('panelBody'),
  panelHandle: $('panelHandle'),
  addBtn: $('addBtn'),
  crosshair: $('crosshair'),
  searchForm: $('searchForm'),
  searchInput: $('searchInput'),
  searchResults: $('searchResults'),
  nearMeBtn: $('nearMeBtn'),
  toast: $('toast'),
};

const state = {
  config: { turnstileSiteKey: '', reportReasons: {}, maxUploadMb: 15 },
  displays: [],
  byId: new Map(),
  markers: new Map(),
  mode: 'browse',
  activeId: null,
  pin: null,
  pinMarker: null,
  youMarker: null,
  turnstileWidget: null,
};

// ---------- Chrome ----------
mountFestoon($('festoon'));
els.searchForm.querySelector('.search-btn').append(icon('search'));
els.nearMeBtn.prepend(icon('locate'));

let toastTimer;
function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 3500);
}

// ---------- Map ----------
const map = L.map('map', {
  zoomControl: false,
  minZoom: DESKTOP.matches ? 4 : 3,
  maxZoom: 20,
  maxBounds: [[-75, 90], [10, 180]],
  maxBoundsViscosity: 0.8,
});
L.control.zoom({ position: 'topright' }).addTo(map);

const cluster = L.markerClusterGroup({
  showCoverageOnHover: false,
  maxClusterRadius: 48,
  disableClusteringAtZoom: 17,
  iconCreateFunction(c) {
    const n = c.getChildCount();
    const size = n < 10 ? 42 : n < 100 ? 52 : 62;
    return L.divIcon({ html: `<div class="cluster"><span>${n}</span></div>`, className: 'cluster-icon', iconSize: [size, size] });
  },
});
map.addLayer(cluster);

/** The middle of the part of the map not hidden behind the panel, in container pixels. */
function visibleCenter() {
  const size = map.getSize();
  if (DESKTOP.matches) {
    const left = els.panel.offsetLeft + els.panel.offsetWidth;
    return L.point(left + (size.x - left) / 2, size.y / 2);
  }
  return L.point(size.x / 2, Math.max(80, (size.y - els.panel.offsetHeight) / 2 + 10));
}

function focusOn(latlng, zoom = map.getZoom()) {
  const offset = visibleCenter().subtract(map.getSize().divideBy(2));
  const center = map.unproject(map.project(latlng, zoom).subtract(offset), zoom);
  if (REDUCED_MOTION.matches) map.setView(center, zoom, { animate: false });
  else map.flyTo(center, zoom, { duration: 0.8 });
}

function fitAustralia() {
  const pad = DESKTOP.matches
    ? { paddingTopLeft: [els.panel.offsetLeft + els.panel.offsetWidth, 20], paddingBottomRight: [20, 20] }
    : { paddingTopLeft: [10, 10], paddingBottomRight: [10, els.panel.offsetHeight] };
  map.fitBounds(AU_BOUNDS, { ...pad, animate: false });
}

function placeText(d) {
  return [d.suburb, d.state].filter(Boolean).join(', ') || 'Australia';
}

function markerIcon(color) {
  return L.divIcon({ className: 'bulb-marker', html: bulbMarkup(color), iconSize: [26, 36], iconAnchor: [13, 34] });
}

function buildMarkers() {
  cluster.clearLayers();
  state.markers.clear();
  const markers = state.displays.map((d) => {
    const marker = L.marker([d.lat, d.lng], { icon: markerIcon(colorFor(d.id)), title: d.title, alt: d.title, riseOnHover: true });
    marker.on('click', () => openDetail(d.id));
    state.markers.set(d.id, marker);
    return marker;
  });
  cluster.addLayers(markers);
}

function highlightActive() {
  for (const [id, marker] of state.markers) {
    marker.getElement()?.classList.toggle('is-active', id === state.activeId);
  }
}
map.on('moveend zoomend', highlightActive);
cluster.on('animationend spiderfied', highlightActive);

// ---------- Data ----------
async function loadConfig() {
  try {
    state.config = await api('/api/config');
  } catch { /* defaults are fine */ }
}

async function loadDisplays() {
  const data = await api('/api/displays');
  state.displays = data.displays;
  state.byId = new Map(data.displays.map((d) => [d.id, d]));
  buildMarkers();
  highlightActive();
  if (state.mode === 'browse') renderBrowse();
}

// ---------- Modes ----------
function setMode(mode) {
  state.mode = mode;
  clearTimeout(browseTimer);
  els.stage.classList.remove('mode-browse', 'mode-detail', 'mode-add');
  els.stage.classList.add(`mode-${mode}`);
  els.panel.classList.remove('is-compact', 'is-expanded', 'is-detail');
  if (mode === 'detail') els.panel.classList.add('is-detail');
  els.panelHandle.setAttribute('aria-expanded', 'false');
  els.stage.classList.remove('sheet-expanded');
  els.addBtn.hidden = mode !== 'browse';
  if (mode !== 'add') {
    clearPin();
    els.crosshair.hidden = true;
  }
  els.panelBody.scrollTop = 0;
}

function setActive(id) {
  state.activeId = id;
  highlightActive();
}

// ---------- Browse ----------
function renderBrowse() {
  const total = state.displays.length;
  const bounds = map.getBounds();
  const center = map.getCenter();
  const inView = state.displays
    .filter((d) => bounds.contains([d.lat, d.lng]))
    .map((d) => ({ d, dist: center.distanceTo([d.lat, d.lng]) }))
    .sort((a, b) => a.dist - b.dist)
    .map((x) => x.d);

  const body = [];
  if (total === 0) {
    body.push(
      h('h2', { class: 'panel-title' }, 'No displays on the map yet'),
      h('div', { class: 'empty' },
        h('p', null, 'This Christmas’s map is just getting started.'),
        h('p', null, 'If your house is lit up, add it so people can find it.'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: openAdd }, 'Add your lights')),
    );
  } else if (map.getZoom() <= 6) {
    body.push(
      h('h2', { class: 'panel-title' }, `${total.toLocaleString()} ${total === 1 ? 'display' : 'displays'} across Australia`),
      h('p', { class: 'panel-sub' }, 'Search your suburb, or use Near me to see houses close to you.'),
    );
  } else if (inView.length === 0) {
    body.push(
      h('h2', { class: 'panel-title' }, 'No displays in this area yet'),
      h('div', { class: 'empty' },
        h('p', null, 'Zoom out to find the nearest ones, or add a house you know about.'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: openAdd }, 'Add your lights')),
    );
  } else {
    body.push(h('h2', { class: 'panel-title' }, `${inView.length} ${inView.length === 1 ? 'display' : 'displays'} on this map`));
  }

  if (inView.length && map.getZoom() > 6) {
    body.push(h('ul', { class: 'display-list' }, inView.slice(0, LIST_LIMIT).map((d) => h('li', null,
      h('button', { class: 'display-row', type: 'button', onclick: () => openDetail(d.id) },
        photoEl(d.photo, 'sq'),
        h('span', { class: 'row-text' }, h('strong', null, d.title), h('span', { class: 'place' }, placeText(d))),
        h('span', { class: 'row-dot', style: `--c: var(--${colorFor(d.id)})`, 'aria-hidden': 'true' })),
    ))));
    if (inView.length > LIST_LIMIT) {
      body.push(h('p', { class: 'more-note' }, `Showing the ${LIST_LIMIT} closest. Zoom in to see the rest.`));
    }
  }
  els.panelBody.replaceChildren(...body);
}

let browseTimer;
map.on('moveend', () => {
  if (state.mode !== 'browse') return;
  clearTimeout(browseTimer);
  browseTimer = setTimeout(() => { if (state.mode === 'browse') renderBrowse(); }, 80);
});

// ---------- Detail ----------
function directionsUrl(d) {
  const isApple = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
  return isApple
    ? `https://maps.apple.com/?daddr=${d.lat},${d.lng}`
    : `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}`;
}

async function share(d) {
  const url = `${location.origin}/?d=${d.id}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: d.title, text: `${d.title}, ${placeText(d)} on Lights Down Under`, url });
    } catch { /* cancelled */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch {
    toast(url);
  }
}

function openDetail(id, { fly = true } = {}) {
  const d = state.byId.get(id);
  if (!d) return;
  setMode('detail');
  setActive(id);
  history.replaceState(null, '', `/?d=${id}`);
  document.title = `${d.title} · Lights Down Under`;

  const reportSlot = h('div');
  const reportBtn = h('button', {
    class: 'btn btn-ghost report-link',
    type: 'button',
    onclick: () => { reportBtn.hidden = true; reportSlot.replaceChildren(reportForm(d)); },
  }, icon('flag'), 'Report a problem');

  els.panelBody.replaceChildren(h('article', { class: 'detail' },
    h('button', { class: 'btn btn-ghost back-btn', type: 'button', onclick: closeDetail }, icon('back'), 'All displays'),
    d.photo ? photoEl(d.photo, 'preview', { alt: d.title, zoomable: true }) : null,
    h('h2', { tabindex: '-1', class: 'detail-title' }, d.title),
    h('p', { class: 'place' }, placeText(d)),
    d.description ? h('p', { class: 'desc' }, d.description) : null,
    h('div', { class: 'detail-actions' },
      h('a', { class: 'btn btn-primary', href: directionsUrl(d), target: '_blank', rel: 'noopener' }, icon('car'), 'Directions'),
      h('button', { class: 'btn', type: 'button', onclick: () => share(d) }, icon('share'), 'Share')),
    reportBtn,
    reportSlot,
  ));
  els.panelBody.querySelector('.detail-title').focus({ preventScroll: true });

  if (fly) focusOn([d.lat, d.lng], Math.max(map.getZoom(), 17));
}

function closeDetail() {
  const id = state.activeId;
  setMode('browse');
  setActive(null);
  history.replaceState(null, '', '/');
  document.title = 'Lights Down Under: Christmas light displays across Australia';
  renderBrowse();
  if (id) els.panelBody.querySelector('.display-row')?.focus({ preventScroll: true });
}

function reportForm(d) {
  const notice = h('p', { class: 'notice', 'aria-live': 'polite' });
  const note = h('textarea', { class: 'input', name: 'note', maxlength: 300, rows: 3 });
  const submit = h('button', { class: 'btn', type: 'submit' }, 'Send report');
  const form = h('form', { class: 'report-form' },
    h('fieldset', null,
      h('legend', null, 'What’s wrong with this display?'),
      Object.entries(state.config.reportReasons || {}).map(([value, label], i) =>
        h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'reason', value, required: i === 0 }), label))),
    h('label', { class: 'field' }, h('span', null, 'Anything else a moderator should know?'), h('small', null, 'Optional'), note),
    submit,
    notice,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const reason = form.querySelector('input[name="reason"]:checked')?.value;
    if (!reason) { notice.textContent = 'Choose a reason first.'; notice.className = 'notice is-error'; return; }
    submit.disabled = true;
    try {
      await api(`/api/displays/${d.id}/report`, { method: 'POST', body: { reason, note: note.value } });
      form.replaceChildren(h('p', { class: 'notice is-ok' }, 'Report sent. A moderator will review this display.'));
    } catch (err) {
      notice.textContent = err.message;
      notice.className = 'notice is-error';
      submit.disabled = false;
    }
  });
  return form;
}

// ---------- Add your lights ----------
function clearPin() {
  if (state.pinMarker) map.removeLayer(state.pinMarker);
  state.pinMarker = null;
  state.pin = null;
}

function positionCrosshair() {
  const p = visibleCenter();
  els.crosshair.style.left = `${p.x}px`;
  els.crosshair.style.top = `${p.y}px`;
}

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve(window.turnstile);
    s.onerror = () => reject(new Error('Spam check failed to load.'));
    document.head.append(s);
  });
}

/** Shrinks big phone photos before upload so they send quickly on mobile data. */
async function shrinkForUpload(file) {
  if (file.size < 1.5 * 1024 * 1024 || !window.createImageBitmap) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
    return blob && blob.size < file.size ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

function openAdd() {
  setMode('add');
  history.replaceState(null, '', '/');
  setActive(null);

  const locStatus = h('p', { class: 'loc-status' });
  const setPinBtn = h('button', { class: 'btn btn-primary', type: 'button' }, icon('pin'), 'Set pin here');
  const myLocBtn = h('button', { class: 'btn', type: 'button' }, icon('locate'), 'Use my location');
  const movePinBtn = h('button', { class: 'btn', type: 'button', hidden: true }, 'Move pin');
  const locRow = h('div', { class: 'row' }, setPinBtn, myLocBtn, movePinBtn);

  const title = h('input', { class: 'input', name: 'title', maxlength: 80, required: true, autocomplete: 'off', placeholder: 'e.g. Reindeer paddock on Oak Street' });
  const desc = h('textarea', { class: 'input', name: 'description', maxlength: 600, rows: 4 });
  const photoInput = h('input', { type: 'file', name: 'photo', accept: 'image/jpeg,image/png,image/webp,image/*', required: true });
  const dropLabel = h('span', null, 'Choose a photo of your lights');
  const dropHint = h('small', null, `JPEG or PNG, up to ${state.config.maxUploadMb} MB`);
  const drop = h('label', { class: 'file-drop' }, h('span', null, dropLabel, h('br'), dropHint), photoInput);
  const turnstileSlot = h('div', { class: 'turnstile' });
  const notice = h('p', { class: 'notice', 'aria-live': 'polite' });
  const submitBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Submit for review');
  const cancelBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: cancelAdd }, 'Cancel');

  const details = h('div', { class: 'add-form', hidden: true },
    h('label', { class: 'field' }, h('span', null, 'Name of your display'), title),
    h('label', { class: 'field' }, h('span', null, 'Details'), h('small', null, 'Optional. When the lights are on, music, charity collections, parking tips.'), desc),
    h('div', { class: 'field' }, h('span', null, 'Photo'), drop),
    turnstileSlot,
    notice,
  );

  const form = h('form', { class: 'add-form', novalidate: true },
    h('div', { class: 'loc-box' }, locStatus, locRow),
    details,
    h('div', { class: 'form-actions' }, submitBtn, cancelBtn),
  );

  els.panelBody.replaceChildren(
    h('h2', { class: 'panel-title' }, 'Add your lights'),
    h('p', { class: 'panel-sub' }, 'A moderator checks each display before it appears on the map.'),
    form,
  );

  let previewUrl;
  photoInput.addEventListener('change', () => {
    const file = photoInput.files[0];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!file) return;
    previewUrl = URL.createObjectURL(file);
    drop.replaceChildren(
      h('span', null, h('img', { src: previewUrl, alt: 'Your photo' }), h('span', { class: 'change' }, 'Choose a different photo')),
      photoInput,
    );
  });

  function startLocating() {
    clearPin();
    els.crosshair.hidden = false;
    positionCrosshair();
    details.hidden = true;
    submitBtn.hidden = true;
    setPinBtn.hidden = false;
    myLocBtn.hidden = false;
    movePinBtn.hidden = true;
    locStatus.className = 'loc-status';
    locStatus.textContent = 'Move the map until the pin sits on your house.';
    if (!DESKTOP.matches) els.panel.classList.add('is-compact');
    if (map.getZoom() < 15) toast('Zoom in close so the pin lands on the right house');
  }

  function setPin(latlng) {
    clearPin();
    state.pin = latlng;
    state.pinMarker = L.marker(latlng, { icon: markerIcon('amber'), draggable: true, keyboard: true, title: 'Your display (drag to adjust)' }).addTo(map);
    state.pinMarker.on('dragend', () => { state.pin = state.pinMarker.getLatLng(); });
    els.crosshair.hidden = true;
    els.panel.classList.remove('is-compact');
    details.hidden = false;
    submitBtn.hidden = false;
    setPinBtn.hidden = true;
    myLocBtn.hidden = true;
    movePinBtn.hidden = false;
    locStatus.className = 'loc-status is-set';
    locStatus.textContent = 'Pin set. Drag it if it’s not quite right.';
    title.focus({ preventScroll: true });

    if (state.config.turnstileSiteKey && state.turnstileWidget == null) {
      loadTurnstile().then((ts) => {
        if (!turnstileSlot.isConnected) return;
        state.turnstileWidget = ts.render(turnstileSlot, { sitekey: state.config.turnstileSiteKey, theme: 'dark', size: 'flexible' });
      }).catch((err) => { notice.textContent = err.message; notice.className = 'notice is-error'; });
    }
  }

  setPinBtn.addEventListener('click', () => {
    if (map.getZoom() < 14) {
      toast('Zoom in closer first so the pin lands on your house');
      return;
    }
    setPin(map.containerPointToLatLng(visibleCenter()));
  });
  myLocBtn.addEventListener('click', () => locateMe(18));
  movePinBtn.addEventListener('click', () => {
    const at = state.pin;
    startLocating();
    if (at) focusOn(at, Math.max(map.getZoom(), 17));
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    notice.className = 'notice';
    notice.textContent = '';
    const fail = (msg, focusEl) => {
      notice.textContent = msg;
      notice.className = 'notice is-error';
      focusEl?.focus();
    };
    if (!state.pin) return fail('Set the pin on your house first.');
    if (title.value.trim().length < 3) return fail('Give your display a name of at least 3 characters.', title);
    const file = photoInput.files[0];
    if (!file) return fail('Add a photo of your lights.', photoInput);

    let token = '';
    if (state.config.turnstileSiteKey) {
      token = window.turnstile?.getResponse(state.turnstileWidget) || '';
      if (!token) return fail('Complete the spam check above the button, then submit again.');
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Uploading…';
    try {
      const fd = new FormData();
      fd.append('title', title.value.trim());
      fd.append('description', desc.value.trim());
      fd.append('lat', state.pin.lat.toFixed(6));
      fd.append('lng', state.pin.lng.toFixed(6));
      fd.append('cf-turnstile-response', token);
      fd.append('photo', await shrinkForUpload(file));
      await api('/api/displays', { method: 'POST', form: fd });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      showSubmitted();
    } catch (err) {
      const focusEl = { title, photo: photoInput }[err.field];
      fail(err.message, focusEl);
      if (err.field === 'location') movePinBtn.click();
      if (state.turnstileWidget != null) window.turnstile?.reset(state.turnstileWidget);
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit for review';
    }
  });

  startLocating();
}

function cancelAdd() {
  state.turnstileWidget = null;
  setMode('browse');
  renderBrowse();
}

function showSubmitted() {
  clearPin();
  state.turnstileWidget = null;
  els.panelBody.replaceChildren(h('div', { class: 'success' },
    h('h2', null, 'Thanks, your lights are in the queue'),
    h('p', null, 'A moderator will check your display. Once it’s approved, it shows up on the map for everyone.'),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { setMode('browse'); renderBrowse(); } }, 'Back to the map'),
  ));
}

els.addBtn.addEventListener('click', openAdd);
map.on('resize', () => { if (!els.crosshair.hidden) positionCrosshair(); });
window.addEventListener('resize', () => { if (!els.crosshair.hidden) positionCrosshair(); });

// ---------- Near me ----------
function locateMe(zoom = 14) {
  if (!navigator.geolocation) {
    toast('Your browser can’t share its location. Search your suburb instead.');
    return;
  }
  els.nearMeBtn.disabled = true;
  navigator.geolocation.getCurrentPosition((pos) => {
    els.nearMeBtn.disabled = false;
    const latlng = L.latLng(pos.coords.latitude, pos.coords.longitude);
    if (!state.youMarker) {
      state.youMarker = L.marker(latlng, {
        icon: L.divIcon({ className: 'you-are-here', iconSize: [16, 16] }),
        interactive: false,
        keyboard: false,
      }).addTo(map);
    } else state.youMarker.setLatLng(latlng);
    focusOn(latlng, zoom);
  }, () => {
    els.nearMeBtn.disabled = false;
    toast('Location is turned off. Search your suburb instead.');
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}
els.nearMeBtn.addEventListener('click', () => locateMe(state.mode === 'add' ? 18 : 14));

// ---------- Search ----------
function closeResults() {
  els.searchResults.hidden = true;
  els.searchResults.replaceChildren();
}

function positionResults() {
  const r = els.searchForm.getBoundingClientRect();
  els.searchResults.style.left = `${Math.max(12, Math.min(r.left, window.innerWidth - els.searchResults.offsetWidth - 12))}px`;
}

els.searchForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = els.searchInput.value.trim();
  if (q.length < 3) return;
  els.searchResults.hidden = false;
  els.searchResults.replaceChildren(h('p', { class: 'search-empty' }, 'Searching…'));
  positionResults();
  try {
    const { results } = await api(`/api/geocode?q=${encodeURIComponent(q)}`);
    if (!results.length) {
      els.searchResults.replaceChildren(h('p', { class: 'search-empty' }, 'No places in Australia match that. Check the spelling, or try a suburb name.'));
      return;
    }
    els.searchResults.replaceChildren(...results.map((r) => h('button', {
      class: 'search-result',
      type: 'button',
      role: 'option',
      onclick: () => {
        closeResults();
        els.searchInput.blur();
        const zoom = r.kind === 'state' ? 7 : LOCALITY_KINDS.has(r.kind) ? 14 : 17;
        focusOn([r.lat, r.lng], zoom);
      },
    }, h('strong', null, r.name), r.area ? h('span', null, r.area) : null)));
    els.searchResults.querySelector('button')?.focus();
  } catch (err) {
    els.searchResults.replaceChildren(h('p', { class: 'search-empty' }, err.message));
  }
});

document.addEventListener('click', (e) => {
  if (!els.searchResults.hidden && !els.searchResults.contains(e.target) && !els.searchForm.contains(e.target)) closeResults();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('.lightbox')) return;
  if (!els.searchResults.hidden) { closeResults(); els.searchInput.focus(); return; }
  if (state.mode === 'detail') closeDetail();
});

// ---------- Bottom sheet ----------
els.panelHandle.addEventListener('click', () => {
  const expanded = els.panel.classList.toggle('is-expanded');
  els.panel.classList.remove('is-compact');
  els.stage.classList.toggle('sheet-expanded', expanded);
  els.panelHandle.setAttribute('aria-expanded', String(expanded));
  els.panelHandle.setAttribute('aria-label', expanded ? 'Collapse panel' : 'Expand panel');
});

// ---------- Start ----------
setMode('browse');
fitAustralia();
renderBrowse();
fitAustralia();
renderBrowse();

await loadConfig();
if (state.config.tiles) {
  const t = state.config.tiles;
  document.getElementById('map').classList.add(`tiles-${t.style === 'tint' ? 'tint' : 'invert'}`);
  L.tileLayer(t.url, { maxZoom: t.maxZoom, attribution: t.attribution, subdomains: 'abc' }).addTo(map);
}
try {
  await loadDisplays();
} catch (err) {
  els.panelBody.replaceChildren(h('div', { class: 'empty' }, h('p', null, err.message)));
}

const deepLink = Number(new URLSearchParams(location.search).get('d'));
if (deepLink) {
  if (state.byId.has(deepLink)) {
    const d = state.byId.get(deepLink);
    map.setView([d.lat, d.lng], 17, { animate: false });
    openDetail(deepLink);
  } else {
    history.replaceState(null, '', '/');
    toast('That display isn’t on this season’s map');
  }
}

setInterval(() => {
  if (document.visibilityState === 'visible') loadDisplays().catch(() => {});
}, 5 * 60 * 1000);
