import { h, api, icon, svg } from './dom.js';
import * as art from './santa-art.js';
import { mdBlock, safeUrl } from './md.js';
import { mountFestoon, bulbMarkup, colorFor } from './lights.js';
import { photoEl } from './photo.js';
import { detailSections, liveStatus, addressText, areaPath } from './details.js';
import { santaLink } from './santa.js';
import { MAX_STOPS, bestOrder, tripKm, km, googleMapsUrl, appleMapsUrl, parseTrail } from './route.js';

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
  topBtn: $('topBtn'),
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
  myRatings: {},
  myVisits: new Set(),
  topSuburb: '',
  topState: null, // null until a state (or '' for all of Australia) is picked: then it's the visitor's own
  streets: [],
  streetById: new Map(),
  streetMarkers: new Map(),
  trail: [],
  trailStart: null,
  fromSign: null,
};

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const IS_APPLE = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;

// ---------- Chrome ----------
mountFestoon($('festoon'));
els.searchForm.querySelector('.search-btn').append(icon('search'));
els.nearMeBtn.prepend(icon('locate'));
els.topBtn.prepend(icon('trophy'));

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

// ---------- Light streets on the map ----------
// Drawn as a string of bulbs along the street (from zoom 13), with a name tag that clusters with the displays.
const STREET_ZOOM = 13;
const streetLines = L.layerGroup();

function streetIcon(s) {
  return L.divIcon({
    className: 'street-marker',
    html: `<span class="street-tag"><span class="street-tag-bulbs" aria-hidden="true"><i></i><i></i><i></i></span>${escHtml(s.name)}</span>`,
    iconSize: [0, 0],
  });
}

function buildStreets() {
  streetLines.clearLayers();
  for (const m of state.streetMarkers.values()) cluster.removeLayer(m);
  state.streetMarkers.clear();
  const markers = [];
  for (const s of state.streets) {
    for (const line of s.lines) {
      // The soft glow doubles as a wide, finger-sized target for the street.
      const glow = L.polyline(line, { className: 'street-glow', weight: 18, bubblingMouseEvents: false });
      glow.on('click', () => tapStreet(s.id));
      streetLines.addLayer(glow);
      streetLines.addLayer(L.polyline(line, { className: 'street-wire', weight: 2, interactive: false }));
      const bulbs = L.polyline(line, { className: `street-bulbs c-${colorFor(s.id)}`, weight: 7, dashArray: '0.5 14', lineCap: 'round', bubblingMouseEvents: false });
      bulbs.on('click', () => tapStreet(s.id));
      streetLines.addLayer(bulbs);
    }
    const marker = L.marker([s.lat, s.lng], { icon: streetIcon(s), title: `${s.name}, a light street`, alt: s.name });
    marker.on('click', () => openStreet(s.id));
    marker.on('add', () => markStreetTag(s.id));
    state.streetMarkers.set(s.id, marker);
    markers.push(marker);
  }
  cluster.addLayers(markers);
  showStreetLines();
}

function showStreetLines() {
  const show = map.getZoom() >= STREET_ZOOM;
  if (show && !map.hasLayer(streetLines)) streetLines.addTo(map);
  if (!show && map.hasLayer(streetLines)) map.removeLayer(streetLines);
  // Zoomed in, the bulbs show where the streets are, so the name tags only appear near the pointer (or after a tap).
  map.getContainer().classList.toggle('street-tags-quiet', show);
  updateNearStreets();
}
map.on('zoomend', showStreetLines);

// ---------- Street name tags: shown near the mouse, or on tap ----------
const HOVER = window.matchMedia('(hover: hover) and (pointer: fine)');
const NEAR_PX = 90;
const nearStreets = new Set();
let tappedStreet = null;
let pointer = null;

function markStreetTag(id) {
  const el = state.streetMarkers.get(id)?.getElement();
  el?.classList.toggle('is-near', nearStreets.has(id) || tappedStreet === id);
}

function setNearStreets(ids) {
  const changed = new Set([...nearStreets, ...ids]);
  nearStreets.clear();
  for (const id of ids) nearStreets.add(id);
  for (const id of changed) markStreetTag(id);
}

/** Pixel distance from a container point to a street's line or its name tag. */
function streetDistance(s, pt) {
  let best = pt.distanceTo(map.latLngToContainerPoint([s.lat, s.lng]));
  for (const line of s.lines) {
    let prev = null;
    for (const ll of line) {
      const p = map.latLngToContainerPoint(ll);
      if (prev) best = Math.min(best, L.LineUtil.pointToSegmentDistance(pt, prev, p));
      prev = p;
    }
  }
  return best;
}

function updateNearStreets() {
  if (!pointer || map.getZoom() < STREET_ZOOM) { setNearStreets([]); return; }
  setNearStreets(state.streets.filter((s) => streetDistance(s, pointer) <= NEAR_PX).map((s) => s.id));
}

let nearFrame = 0;
map.getContainer().addEventListener('mousemove', (e) => {
  if (!HOVER.matches) return;
  pointer = map.mouseEventToContainerPoint(e);
  if (!nearFrame) nearFrame = requestAnimationFrame(() => { nearFrame = 0; updateNearStreets(); });
});
map.getContainer().addEventListener('mouseleave', () => { pointer = null; updateNearStreets(); });
map.on('moveend', updateNearStreets);

/** A tap on the street's bulbs. With a mouse it opens the street; on touch the first tap shows its name, the next opens it. */
function tapStreet(id) {
  if (HOVER.matches || tappedStreet === id) { openStreet(id); return; }
  const prev = tappedStreet;
  tappedStreet = id;
  if (prev != null) markStreetTag(prev);
  markStreetTag(id);
}
map.on('click', () => {
  if (tappedStreet == null) return;
  const prev = tappedStreet;
  tappedStreet = null;
  markStreetTag(prev);
});

/** The light street a display is on, if any. */
const streetOf = (displayId) => state.streets.find((s) => s.displayIds.includes(displayId)) || null;

// ---------- Data ----------
async function loadConfig() {
  try {
    state.config = await api('/api/config');
  } catch { /* defaults are fine */ }
}

async function loadDisplays() {
  const [data, streets] = await Promise.all([
    api('/api/displays'),
    api('/api/streets').catch(() => ({ streets: state.streets })),
  ]);
  state.displays = data.displays;
  state.loaded = true;
  state.byId = new Map(data.displays.map((d) => [d.id, d]));
  state.streets = streets.streets;
  state.streetById = new Map(state.streets.map((s) => [s.id, s]));
  buildMarkers();
  buildStreets();
  highlightActive();
  if (state.mode === 'browse') renderBrowse();
}

// ---------- Modes ----------
function setMode(mode) {
  state.mode = mode;
  clearTimeout(browseTimer);
  els.stage.classList.remove('mode-browse', 'mode-detail', 'mode-add', 'mode-top', 'mode-trail');
  els.stage.classList.add(`mode-${mode}`);
  els.panel.classList.remove('is-compact', 'is-expanded', 'is-detail', 'is-form', 'is-page', 'is-top');
  if (mode === 'detail' || mode === 'top' || mode === 'trail') els.panel.classList.add('is-detail');
  if (mode !== 'trail') map.removeLayer(trailLayer);
  els.topBtn.setAttribute('aria-pressed', String(mode === 'top'));
  els.panelHandle.setAttribute('aria-expanded', 'false');
  els.stage.classList.remove('sheet-expanded');
  els.addBtn.hidden = mode !== 'browse';
  if (mode !== 'add') {
    dropTurnstile();
    state.onMapClick = null;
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
  const streetsInView = map.getZoom() > 6 ? state.streets.filter((s) => bounds.contains([s.lat, s.lng])) : [];

  const body = [];
  if (state.trail.length) body.push(trailBar());
  if (!state.loaded) {
    body.push(h('h2', { class: 'panel-title' }, 'Loading the map…'));
  } else if (total === 0 && !state.streets.length) {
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
      ...overviewList(inView.length ? inView : state.displays),
    );
  } else if (inView.length === 0 && streetsInView.length) {
    body.push(h('h2', { class: 'panel-title' }, `${streetsInView.length} light ${streetsInView.length === 1 ? 'street' : 'streets'} on this map`));
  } else if (inView.length === 0) {
    body.push(
      h('h2', { class: 'panel-title' }, 'No displays in this area yet'),
      h('div', { class: 'empty' },
        h('p', null, 'Zoom out to find the nearest ones, or add a house you know about.'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: openAdd }, 'Add your lights')),
    );
  } else {
    body.push(h('h2', { class: 'panel-title' }, `${inView.length} ${inView.length === 1 ? 'display' : 'displays'} on this map`));
    // The suburb in the middle of the view gets a shortcut to its leaderboard.
    const here = inView.find((d) => d.suburb && d.state);
    if (here) {
      body.push(h('button', { class: 'btn btn-ghost suburb-top', type: 'button', onclick: () => openLeaderboard(here.state, here.suburb) },
        icon('trophy'), `Top rated in ${here.suburb}`));
    }
  }

  // Displays first, then the light streets under them.
  const listDisplays = inView.length && map.getZoom() > 6;
  if (listDisplays) {
    if (streetsInView.length) body.push(h('h3', { class: 'list-heading' }, 'Displays'));
    body.push(h('ul', { class: 'display-list' }, inView.slice(0, LIST_LIMIT).map((d) => h('li', null, displayRow(d)))));
    if (inView.length > LIST_LIMIT) {
      body.push(h('p', { class: 'more-note' }, `Showing the ${LIST_LIMIT} closest. Zoom in to see the rest.`));
    }
  }

  if (streetsInView.length) {
    if (listDisplays) body.push(h('h3', { class: 'list-heading' }, 'Light streets'));
    body.push(h('p', { class: 'panel-sub street-sub' }, 'Streets where lots of houses are lit up. Drive or walk the whole street.'));
    body.push(h('ul', { class: 'display-list street-rows' }, streetsInView.slice(0, LIST_LIMIT).map((s) => h('li', null, streetRow(s)))));
  }
  els.panelBody.replaceChildren(...body);
}

function displayRow(d) {
  return h('button', { class: 'display-row', type: 'button', onclick: () => openDetail(d.id) },
    photoEl(d.photo, 'sq'),
    h('span', { class: 'row-text' }, h('strong', null, d.title), h('span', { class: 'place' }, placeText(d))),
    d.rating?.count ? ratingBadge(d.rating) : null,
    h('span', { class: 'row-dot', style: `--c: var(--${colorFor(d.id)})`, 'aria-hidden': 'true' }));
}

const OVERVIEW_LIMIT = 8;

/** Zoomed out, too far to list by distance: the best rated, then the newest to fill the list. */
function overviewList(displays) {
  const rated = displays.filter((d) => d.rating?.count)
    // In the leaderboard's order: its weighted score, then more ratings, then the earlier display.
    .sort((a, b) => (b.rating.score ?? 0) - (a.rating.score ?? 0) || b.rating.count - a.rating.count || a.createdAt - b.createdAt)
    .slice(0, OVERVIEW_LIMIT);
  const newest = displays.filter((d) => !d.rating?.count)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, OVERVIEW_LIMIT - rated.length);
  const out = [];
  if (rated.length) {
    out.push(h('h3', { class: 'list-heading' }, 'Top rated'),
      h('ul', { class: 'display-list' }, rated.map((d) => h('li', null, displayRow(d)))),
      h('button', { class: 'btn btn-ghost suburb-top overview-more', type: 'button', onclick: () => openLeaderboard('', '') },
        icon('trophy'), 'See all the top rated'));
  }
  if (newest.length) {
    out.push(h('h3', { class: 'list-heading' }, 'Just added'),
      h('ul', { class: 'display-list' }, newest.map((d) => h('li', null, displayRow(d)))));
  }
  return out;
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
  if (state.mode !== 'top' && state.mode !== 'detail' && state.mode !== 'trail') state.returnTo = null;
  if (state.mode === 'trail') state.returnTo = 'trail';
  setMode('detail');
  setActive(id);
  history.replaceState(null, '', `/?d=${id}`);
  document.title = `${d.title} · Lights Down Under`;

  const status = liveStatus(d);
  const reportSlot = h('div');
  const reportBtn = h('button', {
    class: 'btn btn-ghost report-link',
    type: 'button',
    onclick: () => { reportBtn.hidden = true; reportSlot.replaceChildren(reportForm(d)); },
  }, icon('flag'), 'Report a problem');

  const onStreet = streetOf(d.id);
  const fromSign = state.fromSign === d.id;
  els.panelBody.replaceChildren(h('article', { class: 'detail' },
    h('button', { class: 'btn btn-ghost back-btn', type: 'button', onclick: closeDetail }, icon('back'), backLabel()),
    d.photo ? photoEl(d.photo, 'preview', { alt: d.title, zoomable: true }) : null,
    h('h2', { tabindex: '-1', class: 'detail-title' }, d.title),
    h('p', { class: 'place' }, d.street ? addressText(d) : placeText(d)),
    onStreet ? h('button', { class: 'btn btn-ghost on-street', type: 'button', onclick: () => openStreet(onStreet.id) },
      h('span', { class: 'street-tag-bulbs', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), `On ${onStreet.name}, a light street`) : null,
    status.label ? h('p', { class: `live live--${status.state}` }, status.label) : null,
    fromSign ? h('p', { class: 'sign-welcome' }, 'Thanks for scanning the sign. Tap the stars to rate these lights.') : null,
    ratingBlock(d),
    visitBlock(d),
    h('div', { class: 'detail-actions' },
      h('a', { class: 'btn btn-primary', href: directionsUrl(d), target: '_blank', rel: 'noopener' }, icon('car'), 'Directions'),
      h('button', { class: 'btn', type: 'button', onclick: () => share(d) }, icon('share'), 'Share')),
    trailToggle(`d${d.id}`),
    detailSections(d, state.config.form),
    d.description ? h('section', { class: 'detail-block' }, h('h3', null, 'More info'), mdBlock(d.description)) : null,
    d.suburb && d.state ? h('p', { class: 'area-link' },
      h('a', { href: areaPath(d.state, d.suburb) }, `More Christmas lights in ${d.suburb}`)) : null,
    reportBtn,
    reportSlot,
  ));
  els.panelBody.querySelector('.detail-title').focus({ preventScroll: true });
  if (fromSign) els.panelBody.querySelector('.rating')?.scrollIntoView({ block: 'center' });

  if (fly) focusOn([d.lat, d.lng], Math.max(map.getZoom(), 17));
}

function backLabel() {
  if (state.returnTo === 'top') return 'Top rated';
  if (state.returnTo === 'trail') return 'Your trail';
  if (typeof state.returnTo === 'string' && state.returnTo.startsWith('s')) return state.streetById.get(Number(state.returnTo.slice(1)))?.name || 'All displays';
  return 'All displays';
}

function closeDetail() {
  if (state.returnTo === 'top') return openLeaderboard();
  if (state.returnTo === 'trail') return openTrail();
  if (typeof state.returnTo === 'string' && state.returnTo.startsWith('s')) {
    const sid = Number(state.returnTo.slice(1));
    state.returnTo = null;
    if (state.streetById.has(sid)) return openStreet(sid);
  }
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

// ---------- Light street panel ----------
function streetRow(s) {
  const n = s.displayIds.length;
  return h('button', { class: 'display-row street-row', type: 'button', onclick: () => openStreet(s.id) },
    h('span', { class: 'street-thumb', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')),
    h('span', { class: 'row-text' },
      h('strong', null, s.name),
      h('span', { class: 'place' }, [s.suburb, n ? `${n} listed ${n === 1 ? 'display' : 'displays'}` : 'Light street'].join(', '))));
}

function openStreet(id, { fly = true } = {}) {
  const s = state.streetById.get(id);
  if (!s) return;
  const fromTrail = state.mode === 'trail';
  setMode('detail');
  setActive(null);
  state.returnTo = fromTrail ? 'trail' : null;
  history.replaceState(null, '', `/?s=${id}`);
  document.title = `${s.name}, ${s.suburb} · Lights Down Under`;
  const listed = s.displayIds.map((did) => state.byId.get(did)).filter(Boolean);

  els.panelBody.replaceChildren(h('article', { class: 'detail street-detail' },
    h('button', { class: 'btn btn-ghost back-btn', type: 'button', onclick: closeDetail }, icon('back'), fromTrail ? 'Your trail' : 'All displays'),
    h('div', { class: 'street-hero', 'aria-hidden': 'true' }, Array.from({ length: 14 }, () => h('i'))),
    h('h2', { tabindex: '-1', class: 'detail-title' }, s.name),
    h('p', { class: 'place' }, `Light street in ${s.suburb}, ${s.state}`),
    s.note ? h('p', { class: 'street-note' }, s.note) : null,
    h('p', { class: 'panel-sub' }, 'Lots of houses along this street are lit up. Go slowly, or park nearby and walk it.'),
    h('div', { class: 'detail-actions' },
      h('a', { class: 'btn btn-primary', href: directionsUrl(s), target: '_blank', rel: 'noopener' }, icon('car'), 'Directions'),
      h('button', { class: 'btn', type: 'button', onclick: () => shareLink(`${location.origin}/?s=${s.id}`, `${s.name}, ${s.suburb}: a Christmas light street`) }, icon('share'), 'Share')),
    trailToggle(`s${s.id}`),
    listed.length ? h('section', { class: 'detail-block' },
      h('h3', null, listed.length === 1 ? 'Listed on this street' : `${listed.length} displays listed on this street`),
      h('ul', { class: 'display-list' }, listed.map((d) => h('li', null,
        h('button', { class: 'display-row', type: 'button', onclick: () => { state.returnTo = `s${s.id}`; openDetail(d.id); } },
          photoEl(d.photo, 'sq'),
          h('span', { class: 'row-text' }, h('strong', null, d.title), h('span', { class: 'place' }, d.street || placeText(d))),
          d.rating?.count ? ratingBadge(d.rating) : null))))) : null,
    h('p', { class: 'area-link' }, h('a', { href: areaPath(s.state, s.suburb) }, `More Christmas lights in ${s.suburb}`)),
  ));
  els.panelBody.querySelector('.detail-title').focus({ preventScroll: true });

  if (!fly) return;
  const pts = s.lines.flat();
  if (pts.length > 1) {
    const pad = DESKTOP.matches
      ? { paddingTopLeft: [els.panel.offsetLeft + els.panel.offsetWidth + 40, 60], paddingBottomRight: [60, 60] }
      : { paddingTopLeft: [30, 30], paddingBottomRight: [30, els.panel.offsetHeight + 20] };
    map.flyToBounds(L.latLngBounds(pts), { ...pad, maxZoom: 17, duration: REDUCED_MOTION.matches ? 0 : 0.8 });
  } else {
    focusOn([s.lat, s.lng], Math.max(map.getZoom(), 16));
  }
}

async function shareLink(url, text) {
  if (navigator.share) {
    try { await navigator.share({ title: text, text, url }); } catch { /* cancelled */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch {
    toast(url);
  }
}

// ---------- Lights trail ----------
// Pick up to MAX_STOPS displays and light streets; they're put in the shortest order and handed to a maps app.
const TRAIL_KEY = 'ldu-trail';
const trailLayer = L.layerGroup();

function saveTrail() {
  try { localStorage.setItem(TRAIL_KEY, state.trail.join('.')); } catch { /* private mode */ }
}

function trailStop(key) {
  const id = Number(key.slice(1));
  if (key[0] === 'd') {
    const d = state.byId.get(id);
    return d && { key, kind: 'display', id, title: d.title, place: d.street ? `${d.street}, ${d.suburb || ''}`.replace(/, $/, '') : placeText(d), lat: d.lat, lng: d.lng };
  }
  const s = state.streetById.get(id);
  return s && { key, kind: 'street', id, title: s.name, place: `Light street in ${s.suburb}`, lat: s.lat, lng: s.lng };
}

/** The trail's stops that are still on the map, in the shortest order. */
function orderedTrail() {
  const stops = state.trail.map(trailStop).filter(Boolean);
  return bestOrder(stops, state.trailStart).map((i) => stops[i]);
}

function toggleTrailStop(key) {
  if (state.trail.includes(key)) {
    state.trail = state.trail.filter((k) => k !== key);
    toast('Taken off your trail');
  } else if (state.trail.length >= MAX_STOPS) {
    toast(`A trail can have up to ${MAX_STOPS} stops. Take one off first.`);
    return false;
  } else {
    state.trail = [...state.trail, key];
    toast(state.trail.length === 1 ? 'Started your lights trail. Add a few more stops.' : `Added to your trail: ${state.trail.length} stops`);
  }
  saveTrail();
  return true;
}

function trailToggle(key) {
  const btn = h('button', { class: 'btn btn-ghost trail-toggle', type: 'button' });
  const link = h('button', { class: 'btn btn-ghost trail-see', type: 'button', onclick: openTrail });
  const show = () => {
    const on = state.trail.includes(key);
    btn.setAttribute('aria-pressed', String(on));
    btn.replaceChildren(icon(on ? 'check' : 'plus'), on ? 'On your lights trail' : 'Add to your lights trail');
    link.hidden = !state.trail.length;
    link.textContent = `See your trail (${state.trail.length} ${state.trail.length === 1 ? 'stop' : 'stops'})`;
  };
  btn.addEventListener('click', () => { if (toggleTrailStop(key)) show(); });
  show();
  return h('div', { class: 'trail-actions' }, btn, link);
}

function trailBar() {
  const n = state.trail.length;
  return h('button', { class: 'trail-bar', type: 'button', onclick: openTrail },
    h('span', { class: 'trail-bar-dots', 'aria-hidden': 'true' }, Array.from({ length: Math.min(n, 5) }, () => h('i'))),
    h('span', { class: 'trail-bar-text' }, h('strong', null, 'Your lights trail'), h('span', null, `${n} ${n === 1 ? 'stop' : 'stops'}. Plan the route`)),
    icon('back'));
}

function drawTrail(ordered) {
  trailLayer.clearLayers();
  if (!ordered.length) return map.removeLayer(trailLayer);
  const pts = ordered.map((p) => [p.lat, p.lng]);
  if (state.trailStart) pts.unshift([state.trailStart.lat, state.trailStart.lng]);
  trailLayer.addLayer(L.polyline(pts, { className: 'trail-line', weight: 3, dashArray: '2 9', lineCap: 'round', interactive: false }));
  ordered.forEach((p, i) => {
    const m = L.marker([p.lat, p.lng], {
      icon: L.divIcon({ className: 'trail-marker', html: `<span>${i + 1}</span>`, iconSize: [30, 30] }),
      title: `Stop ${i + 1}: ${p.title}`,
      zIndexOffset: 1000,
    });
    m.on('click', () => (p.kind === 'display' ? openDetail(p.id) : openStreet(p.id)));
    trailLayer.addLayer(m);
  });
  trailLayer.addTo(map);
}

function fitTrail(ordered) {
  const pts = ordered.map((p) => [p.lat, p.lng]);
  if (state.trailStart) pts.push([state.trailStart.lat, state.trailStart.lng]);
  if (!pts.length) return;
  const pad = DESKTOP.matches
    ? { paddingTopLeft: [els.panel.offsetLeft + els.panel.offsetWidth + 50, 70], paddingBottomRight: [70, 70] }
    : { paddingTopLeft: [40, 40], paddingBottomRight: [40, els.panel.offsetHeight + 30] };
  map.flyToBounds(L.latLngBounds(pts), { ...pad, maxZoom: 16, duration: REDUCED_MOTION.matches ? 0 : 0.8 });
}

function openTrail({ fit = true } = {}) {
  setMode('trail');
  setActive(null);
  state.returnTo = null;
  history.replaceState(null, '', state.trail.length ? `/?trail=${state.trail.join('.')}` : '/');
  document.title = 'Your lights trail · Lights Down Under';
  // Drop stops that have left the map (taken down, or last season's).
  const before = state.trail.length;
  state.trail = state.trail.filter((k) => trailStop(k));
  if (state.trail.length !== before) saveTrail();
  const ordered = orderedTrail();
  drawTrail(ordered);

  const heading = h('h2', { class: 'panel-title', tabindex: '-1' }, 'Your lights trail');
  const back = h('button', { class: 'btn btn-ghost back-btn', type: 'button', onclick: closeTrail }, icon('back'), 'Map');
  if (!ordered.length) {
    els.panelBody.replaceChildren(back, heading,
      h('div', { class: 'empty' },
        h('p', null, `Plan a night of Christmas lights. Open any display or light street and tap Add to your lights trail. Add up to ${MAX_STOPS} and we’ll work out the shortest way round.`)));
    heading.focus({ preventScroll: true });
    return;
  }

  const startBox = h('input', { type: 'checkbox', checked: Boolean(state.trailStart) });
  startBox.addEventListener('change', () => {
    if (!startBox.checked) {
      state.trailStart = null;
      openTrail({ fit: false });
      return;
    }
    if (!navigator.geolocation) {
      toast('Your browser can’t share your location.');
      startBox.checked = false;
      return;
    }
    startBox.disabled = true;
    navigator.geolocation.getCurrentPosition((pos) => {
      state.trailStart = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      if (state.mode === 'trail') openTrail();
    }, () => {
      toast('Couldn’t get your location. Check location access for this site.');
      startBox.checked = false;
      startBox.disabled = false;
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
  });

  const total = tripKm(ordered, state.trailStart);
  const list = h('ol', { class: 'trail-list' }, ordered.map((p, i) => {
    const from = i ? ordered[i - 1] : state.trailStart;
    const hop = from ? km(from, p) : null;
    return h('li', null,
      h('span', { class: 'trail-num', 'aria-hidden': 'true' }, String(i + 1)),
      h('button', { class: 'trail-stop', type: 'button', onclick: () => (p.kind === 'display' ? openDetail(p.id) : openStreet(p.id)) },
        h('strong', null, p.title),
        h('span', null, [p.place, hop !== null ? `${hop < 1 ? `${Math.round(hop * 1000)} m` : `${hop.toFixed(1)} km`} ${i ? 'from the last stop' : 'from you'}` : ''].filter(Boolean).join('. '))),
      h('a', { class: 'btn btn-ghost trail-go', href: IS_APPLE ? appleMapsUrl(p) : `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`, target: '_blank', rel: 'noopener', 'aria-label': `Directions to ${p.title}` }, icon('car')),
      h('button', { class: 'btn btn-ghost trail-remove', type: 'button', 'aria-label': `Take ${p.title} off the trail`, onclick: () => { toggleTrailStop(p.key); openTrail({ fit: false }); } }, icon('close')));
  }));

  const clear = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Clear the trail');
  let armed = false;
  clear.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      clear.textContent = 'Tap again to clear it';
      setTimeout(() => { armed = false; clear.textContent = 'Clear the trail'; }, 4000);
      return;
    }
    state.trail = [];
    state.trailStart = null;
    saveTrail();
    openTrail();
  });

  els.panelBody.replaceChildren(...[
    back,
    heading,
    h('p', { class: 'panel-sub' }, ordered.length < 2
      ? 'Add another display or light street and we’ll plan the shortest way round.'
      : `In the shortest order${state.trailStart ? ' from where you are' : ''}: about ${total < 1 ? `${Math.round(total * 1000)} m` : `${total.toFixed(1)} km`} between stops in a straight line.`),
    h('label', { class: 'trail-start' }, startBox, h('span', null, 'Start from where I am')),
    list,
    h('div', { class: 'detail-actions trail-open' },
      h('a', { class: 'btn btn-primary', href: googleMapsUrl(ordered, state.trailStart), target: '_blank', rel: 'noopener' }, icon('car'), 'Open in Google Maps'),
      h('button', { class: 'btn', type: 'button', onclick: () => shareLink(`${location.origin}/?trail=${state.trail.join('.')}`, 'My Christmas lights trail') }, icon('share'), 'Share')),
    h('p', { class: 'trail-hint' }, IS_APPLE
      ? 'Google Maps takes the whole trail in one go. Apple Maps only takes one stop at a time, so use the car button on each stop instead.'
      : 'Google Maps opens with every stop in order. Or use the car button on a stop to go one at a time.'),
    h('p', { class: 'trail-hint' }, `${state.trail.length} of ${MAX_STOPS} stops used.`),
    clear,
  ].filter(Boolean));
  heading.focus({ preventScroll: true });
  if (fit) fitTrail(ordered);
}

function closeTrail() {
  setMode('browse');
  history.replaceState(null, '', '/');
  document.title = 'Lights Down Under: Christmas light displays across Australia';
  renderBrowse();
}

// ---------- Ratings ----------
const starWord = (n) => `${n} ${n === 1 ? 'star' : 'stars'}`;
const ratingsWord = (n) => `${n.toLocaleString()} ${n === 1 ? 'rating' : 'ratings'}`;

function ratingBadge(rating) {
  return h('span', { class: 'rating-badge', title: `${rating.avg} out of 5 from ${ratingsWord(rating.count)}` },
    icon('star'), h('span', null, rating.avg.toFixed(1)),
    h('span', { class: 'visually-hidden' }, ` out of 5 from ${ratingsWord(rating.count)}`));
}

function ratingSummaryText(rating) {
  return rating?.count ? `${rating.avg.toFixed(1)} from ${ratingsWord(rating.count)}` : 'No ratings yet. Be the first.';
}

/** Average plus a 1–5 star picker. Stars are real radio buttons, so arrow keys work. */
function ratingBlock(d) {
  const summary = h('p', { class: 'rating-summary' });
  const note = h('p', { class: 'rating-note', 'aria-live': 'polite' });
  const name = `stars-${d.id}`;
  const labels = [1, 2, 3, 4, 5].map((n) => h('label', { class: 'star', 'data-n': n },
    h('input', { type: 'radio', name, value: n }),
    icon('star'),
    h('span', { class: 'visually-hidden' }, starWord(n))));
  const picker = h('fieldset', { class: 'star-picker' },
    h('legend', null, 'Your rating'), h('div', { class: 'stars' }, labels));

  function paint(value) {
    labels.forEach((l, i) => l.classList.toggle('is-on', i < value));
  }
  function show() {
    const mine = state.myRatings[d.id] || 0;
    summary.replaceChildren(...[
      d.rating?.count ? h('span', { class: 'rating-stars', 'aria-hidden': 'true' },
        [1, 2, 3, 4, 5].map((n) => h('span', { class: `mini-star${d.rating.avg >= n - 0.25 ? ' is-on' : ''}` }, icon('star')))) : null,
      ratingSummaryText(d.rating)].filter(Boolean));
    labels.forEach((l, i) => { l.querySelector('input').checked = i + 1 === mine; });
    paint(mine);
  }

  const starsRow = picker.querySelector('.stars');
  labels.forEach((l, i) => l.addEventListener('pointerenter', () => paint(i + 1)));
  starsRow.addEventListener('pointerleave', () => paint(state.myRatings[d.id] || 0));

  picker.addEventListener('change', async (e) => {
    const stars = Number(e.target.value);
    const before = state.myRatings[d.id];
    state.myRatings[d.id] = stars;
    paint(stars);
    note.className = 'rating-note';
    note.textContent = 'Saving…';
    try {
      const res = await api(`/api/displays/${d.id}/rating`, { method: 'POST', body: { stars } });
      d.rating = res.rating;
      note.textContent = before ? `Changed to ${starWord(stars)}.` : `Thanks! You gave it ${starWord(stars)}.`;
    } catch (err) {
      if (before) state.myRatings[d.id] = before; else delete state.myRatings[d.id];
      note.className = 'rating-note is-error';
      note.textContent = err.message;
    }
    show();
  });

  show();
  // The map's display list can be a minute old; get the current numbers for this one.
  // count=1 records the view for the owner's stats (src=sign: they scanned the yard sign).
  const src = state.fromSign === d.id ? '&src=sign' : '';
  state.fromSign = null;
  api(`/api/displays/${d.id}?count=1${src}`).then((fresh) => {
    if (!fresh?.rating || !summary.isConnected) return;
    d.rating = fresh.rating;
    if (typeof fresh.visits === 'number' && fresh.visits !== d.visits) {
      d.visits = fresh.visits;
      const c = summary.closest('.detail')?.querySelector('.visit-count');
      if (c) c.textContent = beenText(d.visits);
    }
    show();
  }).catch(() => {});
  return h('section', { class: 'rating' }, summary, picker, note);
}

async function loadMine() {
  try {
    const mine = await api('/api/mine');
    state.myRatings = mine.ratings || {};
    state.myVisits = new Set(mine.visits || []);
  } catch {
    state.myRatings = {};
    state.myVisits = new Set();
  }
}

// ---------- "I've been" ----------
const beenText = (n) => (n ? `${n.toLocaleString()} ${n === 1 ? 'person has' : 'people have'} been` : 'Be the first to say you’ve been');

function visitBlock(d) {
  const count = h('span', { class: 'visit-count' });
  const btn = h('button', { class: 'btn visit-btn', type: 'button' });
  function show() {
    const been = state.myVisits.has(d.id);
    btn.setAttribute('aria-pressed', String(been));
    btn.replaceChildren(icon(been ? 'check' : 'pin'), been ? 'I’ve been' : 'I’ve been here');
    count.textContent = beenText(d.visits || 0);
  }
  btn.addEventListener('click', async () => {
    const been = state.myVisits.has(d.id);
    btn.disabled = true;
    try {
      const res = await api(`/api/displays/${d.id}/visit`, { method: been ? 'DELETE' : 'POST' });
      d.visits = res.count;
      if (res.visited) state.myVisits.add(d.id); else state.myVisits.delete(d.id);
      if (res.visited) toast('Thanks! Counted your visit.');
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false;
      show();
    }
  });
  show();
  return h('div', { class: 'visit' }, btn, count);
}

// ---------- Leaderboard ----------
// The state the visitor is probably in, from their device's timezone (no need to ask for their location).
const TZ_STATES = {
  'Australia/Sydney': 'NSW', 'Australia/Canberra': 'ACT', 'Australia/ACT': 'ACT', 'Australia/NSW': 'NSW', 'Australia/Broken_Hill': 'NSW',
  'Australia/Melbourne': 'VIC', 'Australia/Victoria': 'VIC', 'Australia/Brisbane': 'QLD', 'Australia/Lindeman': 'QLD', 'Australia/Queensland': 'QLD',
  'Australia/Adelaide': 'SA', 'Australia/South': 'SA', 'Australia/Perth': 'WA', 'Australia/West': 'WA', 'Australia/Eucla': 'WA',
  'Australia/Hobart': 'TAS', 'Australia/Tasmania': 'TAS', 'Australia/Currie': 'TAS', 'Australia/Darwin': 'NT', 'Australia/North': 'NT',
};
function homeState() {
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* no guess */ }
  return TZ_STATES[tz] || '';
}

async function openLeaderboard(stateFilter = state.topState, suburbFilter = stateFilter === state.topState ? state.topSuburb : '') {
  // Not picked yet: start with the visitor's own state. ('' is all of Australia, picked on purpose.)
  if (stateFilter == null) stateFilter = homeState();
  // These can come from the URL: only real states, and suburbs that have displays, get through.
  if (!(state.config.form?.states || []).includes(stateFilter)) stateFilter = '';
  if (suburbFilter && !state.displays.some((d) => d.state === stateFilter && d.suburb === suburbFilter)) suburbFilter = '';
  setMode('top');
  setActive(null);
  state.topState = stateFilter;
  state.topSuburb = stateFilter ? suburbFilter : '';
  suburbFilter = state.topSuburb;
  state.returnTo = null;
  const qs = new URLSearchParams();
  if (stateFilter) qs.set('top', stateFilter);
  if (suburbFilter) qs.set('suburb', suburbFilter);
  history.replaceState(null, '', stateFilter ? `/?${qs}` : '/?top=all');
  document.title = 'Top rated · Lights Down Under';

  const filter = h('select', { class: 'input top-filter', 'aria-label': 'Show displays in' },
    h('option', { value: '' }, 'All of Australia'),
    (state.config.form?.states || []).map((s) => h('option', { value: s, selected: s === stateFilter }, s)));
  filter.addEventListener('change', () => openLeaderboard(filter.value, ''));

  // Every suburb with displays, so a suburb can be picked without choosing a state first.
  // Grouped by state (just the chosen state's, once one is picked), alphabetical.
  const byState = new Map();
  for (const d of state.displays) {
    if (!d.suburb || !d.state || (stateFilter && d.state !== stateFilter)) continue;
    if (!byState.has(d.state)) byState.set(d.state, new Set());
    byState.get(d.state).add(d.suburb);
  }
  const stateOrder = state.config.form?.states || [...byState.keys()];
  const suburbSelect = byState.size ? h('select', { class: 'input top-filter', 'aria-label': 'Suburb or town' },
    h('option', { value: '' }, stateFilter ? `Every suburb in ${stateFilter}` : 'Pick a suburb or town'),
    stateOrder.filter((st) => byState.has(st)).map((st) => h('optgroup', { label: st },
      [...byState.get(st)].sort((a, b) => a.localeCompare(b)).map((name) =>
        h('option', { value: `${st}|${name}`, selected: st === stateFilter && name === suburbFilter }, name))))) : null;
  suburbSelect?.addEventListener('change', () => {
    const [st, name] = suburbSelect.value.split('|');
    openLeaderboard(st || stateFilter, name || '');
  });
  const pageLink = stateFilter ? h('p', { class: 'area-link' },
    h('a', { href: areaPath(stateFilter, suburbFilter || null) }, suburbFilter ? `See the ${suburbFilter} page` : `See the ${stateFilter} page`)) : null;
  const listSlot = h('div', { class: 'top-gallery', 'aria-busy': 'true' }, h('p', { class: 'panel-sub' }, 'Loading…'));
  const heading = h('h2', { class: 'panel-title top-title', tabindex: '-1' },
    suburbFilter ? `Top rated in ${suburbFilter}` : stateFilter ? `Top rated in ${stateFilter}` : 'Top rated this Christmas');

  els.panel.classList.add('is-page', 'is-top');
  els.panelBody.replaceChildren(h('div', { class: 'page-wrap page-wrap--wide top-page' }, ...[
    h('button', { class: 'btn btn-ghost back-btn', type: 'button', onclick: closeLeaderboard }, icon('back'), 'Map'),
    h('header', { class: 'top-head' },
      h('div', { class: 'top-title-row' },
        h('span', { class: 'top-cane' }, svg(art.cane)),
        heading,
        h('span', { class: 'top-cane top-cane--flip' }, svg(art.cane))),
      h('p', { class: 'panel-sub' }, 'Ranked by visitors’ stars. Displays with more ratings count for more.'),
      h('div', { class: 'top-filters' }, filter, suburbSelect)),
    listSlot,
    pageLink,
    snowbank(),
  ].filter(Boolean)));
  heading.focus({ preventScroll: true });

  try {
    const q = new URLSearchParams();
    if (stateFilter) q.set('state', stateFilter);
    if (suburbFilter) q.set('suburb', suburbFilter);
    const { entries, sections = [] } = await api(`/api/leaderboard${q.size ? `?${q}` : ''}`);
    if (state.mode !== 'top' || state.topState !== stateFilter || state.topSuburb !== suburbFilter) return;
    listSlot.removeAttribute('aria-busy');
    if (!entries.length) {
      listSlot.replaceChildren(h('div', { class: 'top-empty' },
        h('span', { class: 'top-empty-gift' }, svg(art.present('red'))),
        h('div', null,
          h('p', { class: 'top-empty-title' }, suburbFilter ? `No rated displays in ${suburbFilter} yet` : stateFilter ? `No rated displays in ${stateFilter} yet` : 'No displays have been rated yet'),
          h('p', null, 'Open a display on the map and give it some stars. The first one rated goes straight to the top.'),
          h('div', { class: 'top-empty-actions' },
            h('button', { class: 'btn btn-primary', type: 'button', onclick: closeLeaderboard }, 'Find a display on the map'),
            stateFilter ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => openLeaderboard('', '') }, 'See all of Australia') : null))));
      return;
    }
    // The top three get the big frames; then one shelf per state (or per suburb, inside a state),
    // or the rest of the list when a single suburb is picked.
    const podium = h('ol', { class: 'top-podium', 'aria-label': 'Top three' }, entries.slice(0, 3).map((e) => h('li', null, topCard(e, { big: true }))));
    const shelves = sections.length
      ? sections.map((s) => h('section', { class: 'top-shelf' },
        h('div', { class: 'top-shelf-head' },
          h('h3', { class: 'top-tag' }, stateFilter ? s.name : `Best in ${s.name}`),
          h('button', {
            class: 'btn btn-ghost', type: 'button',
            onclick: () => openLeaderboard(s.state, stateFilter ? s.name : ''),
          }, `See all in ${s.name}`)),
        h('ol', { class: 'top-grid' }, s.entries.map((e) => h('li', null, topCard(e))))))
      : entries.length > 3 ? [h('section', { class: 'top-shelf' },
        h('div', { class: 'top-shelf-head' }, h('h3', { class: 'top-tag' }, `The rest of the top ${entries.length}`)),
        h('ol', { class: 'top-grid', start: 4 }, entries.slice(3).map((e) => h('li', null, topCard(e)))))] : [];
    listSlot.replaceChildren(podium, ...shelves);
  } catch (err) {
    listSlot.replaceChildren(h('div', { class: 'empty' }, h('p', null, err.message)));
  }
}

/** A gallery frame for one display. Ranks inside a state or suburb shelf are that shelf's own. */
function topCard(e, { big = false } = {}) {
  return h('button', {
    class: `top-card${big ? ' top-card--big' : ''}`,
    type: 'button',
    onclick: () => {
      if (!state.byId.has(e.id)) return toast('That display isn’t on the map any more');
      state.returnTo = 'top';
      openDetail(e.id);
    },
  },
    h('span', { class: 'top-frame' },
      photoEl(e.photo, 'preview', { lazy: true, alt: '' }),
      h('span', { class: `top-rank${e.rank <= 3 ? ` rank-${e.rank}` : ''}` }, h('span', { class: 'visually-hidden' }, 'Number '), String(e.rank))),
    h('span', { class: 'top-card-text' },
      h('strong', null, e.title),
      h('span', { class: 'place' }, placeText(e)),
      h('span', { class: 'top-card-score' }, ratingBadge(e.rating), h('small', null, ratingsWord(e.rating.count)))));
}

/** Snow along the bottom of the page, with penguins waddling across and two elves. */
function snowbank() {
  const strip = h('div', { class: 'xmas-parade' },
    ['walk', 'walk-back', 'slide', 'walk'].map((kind, i) => {
      const el = h('span', {
        class: `parade-penguin parade-penguin--${kind}`,
        style: `animation-delay:${-i * 7}s; animation-duration:${kind === 'slide' ? 16 : 34 + i * 5}s; --s:${0.75 + (i % 2) * 0.2}`,
      });
      el.innerHTML = `<span class="waddle">${art.penguin}</span>`;
      return el;
    }),
    h('span', { class: 'parade-elf parade-elf--a' }, svg(art.elfGift)),
    h('span', { class: 'parade-elf parade-elf--b' }, svg(art.elfWave)));
  new ResizeObserver(([e]) => strip.style.setProperty('--w', `${e.contentRect.width}px`)).observe(strip);
  return h('div', { class: 'xmas-snowbank', 'aria-hidden': 'true' }, strip);
}

function closeLeaderboard() {
  setMode('browse');
  history.replaceState(null, '', '/');
  document.title = 'Lights Down Under: Christmas light displays across Australia';
  renderBrowse();
  els.topBtn.focus({ preventScroll: true });
}

els.topBtn.addEventListener('click', () => (state.mode === 'top' ? closeLeaderboard() : openLeaderboard()));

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

let turnstileLoading = null;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  turnstileLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve(window.turnstile);
    s.onerror = () => { turnstileLoading = null; s.remove(); reject(new Error('Spam check failed to load.')); };
    document.head.append(s);
  });
  return turnstileLoading;
}

/** Removes the spam check widget, so opening the form again renders a fresh one. */
function dropTurnstile() {
  if (state.turnstileWidget == null) return;
  try { window.turnstile?.remove(state.turnstileWidget); } catch { /* already gone */ }
  state.turnstileWidget = null;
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

const STEPS = [
  { id: 'about', title: 'About the display', short: 'About' },
  { id: 'where', title: 'Where is it?', short: 'Where' },
  { id: 'display', title: 'What’s it like?', short: 'Lights' },
  { id: 'when', title: 'When can people visit?', short: 'When' },
  { id: 'extras', title: 'A few extras', short: 'Extras' },
];
const STREET_WITH_NUMBER = /^\s*(?:(?:unit|apt|flat|shop|lot)\s*\d+[a-z]?\s*[,/]?\s*)?\d+[a-z]?(?:\s*[/-]\s*\d+[a-z]?)?\s+[a-z]/i;
const LOT_ONLY = /^\s*lot\s*\d+[a-z]?\s+[a-z]/i;

function choice(name, value, label, hint) {
  return h('label', { class: 'choice' },
    h('input', { type: 'radio', name, value }),
    h('span', { class: 'choice-text' }, h('strong', null, label), hint ? h('small', null, hint) : null));
}

function field(label, control, { hint, optional } = {}) {
  return h('label', { class: 'field' },
    h('span', null, label, optional ? h('em', { class: 'optional' }, ' optional') : null),
    hint ? h('small', null, hint) : null,
    control);
}

const input = (name, props = {}) => h('input', { class: 'input', name, autocomplete: 'off', ...props });

function openAdd() {
  setMode('add');
  history.replaceState(null, '', '/');
  setActive(null);
  els.panel.classList.add('is-form');

  const cfg = state.config.form || { relationships: {}, displayTypes: {}, features: {}, states: [] };
  let step = 0;
  let locating = false;

  // ----- Step 1: about
  const title = input('title', { maxlength: 80, placeholder: 'e.g. The Reindeer Paddock' });
  const relationship = h('div', { class: 'choices', role: 'radiogroup' },
    Object.entries(cfg.relationships).map(([v, r]) => choice('relationship', v, r.label, r.hint)));

  // ----- Step 2: where
  const street = input('street', { maxlength: 120, placeholder: 'e.g. 12 Smith Street', autocomplete: 'address-line1' });
  const suburb = input('suburb', { maxlength: 60, autocomplete: 'address-level2' });
  const stateSel = h('select', { class: 'input', name: 'state', autocomplete: 'address-level1' },
    h('option', { value: '' }, 'Choose…'), cfg.states.map((s) => h('option', { value: s }, s)));
  const postcode = input('postcode', { maxlength: 4, inputmode: 'numeric', autocomplete: 'postal-code' });
  const findBtn = h('button', { class: 'btn btn-primary', type: 'button' }, icon('search'), 'Find on map');
  const locStatus = h('p', { class: 'loc-status' }, 'Type the address and find it on the map, or place the pin yourself and we’ll fill in the address.');
  const setPinBtn = h('button', { class: 'btn btn-primary', type: 'button', hidden: true }, icon('pin'), 'Set pin here');
  const myLocBtn = h('button', { class: 'btn', type: 'button', hidden: true }, icon('locate'), 'Use my location');
  const placeBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Place the pin myself');
  const addressFields = h('div', { class: 'address-fields' },
    field('Street address', street, { hint: 'Include the house number' }),
    h('div', { class: 'field-row' },
      field('Suburb or town', suburb),
      field('State', stateSel)),
    field('Postcode', postcode, { optional: true }),
    findBtn);

  // ----- Step 3: the display
  const displayType = h('div', { class: 'choices', role: 'radiogroup' },
    Object.entries(cfg.displayTypes).map(([v, t]) => choice('displayType', v, t.label, t.hint)));
  const features = h('div', { class: 'chips' },
    Object.entries(cfg.features).map(([v, label]) =>
      h('label', { class: 'chip' }, h('input', { type: 'checkbox', name: 'features', value: v }), h('span', null, label))));
  const radioFreq = input('radioFreq', { maxlength: 12, inputmode: 'decimal', placeholder: 'e.g. 88.1' });
  const radioField = field('Radio frequency (FM)', radioFreq, { hint: 'If the music plays on a radio transmitter, so visitors can tune in from the car', optional: true });
  const donationUrl = input('donationUrl', { type: 'url', maxlength: 300, inputmode: 'url', placeholder: 'https://', autocomplete: 'url' });
  const donationField = field('Donation link', donationUrl, { hint: 'The charity’s page where visitors can give. It shows as a Donate button.', optional: true });
  donationField.classList.add('donation-field');
  const photoInput = h('input', { type: 'file', name: 'photo', accept: 'image/jpeg,image/png,image/webp,image/*' });
  const drop = h('label', { class: 'file-drop' },
    h('span', { class: 'file-drop-gift' }, svg(art.present('green'))),
    h('span', null, 'Choose a photo of the lights', h('br'), h('small', null, `JPEG or PNG, up to ${state.config.maxUploadMb} MB`)),
    photoInput);

  // ----- Step 4: when
  const startDate = input('startDate', { type: 'date' });
  const endDate = input('endDate', { type: 'date' });
  const lightsOn = input('lightsOn', { type: 'time' });
  const lightsOff = input('lightsOff', { type: 'time' });

  // ----- Step 5: extras
  const theme = input('theme', { maxlength: 60, placeholder: 'e.g. Frozen, classic, Aussie bush Christmas' });
  const favourite = input('favouriteDetail', { maxlength: 200 });
  const accessibility = input('accessibility', { maxlength: 120, placeholder: 'e.g. flat footpath, pram friendly' });
  const parking = input('parking', { maxlength: 120, placeholder: 'e.g. street parking, busy after 8pm' });
  const yearsRunning = input('yearsRunning', { type: 'number', min: 1, max: 99, inputmode: 'numeric' });
  const setupTime = input('setupTime', { maxlength: 60, placeholder: 'e.g. three weekends' });
  const desc = h('textarea', { class: 'input', name: 'description', maxlength: 600, rows: 4 });

  // Each extra is a button; pressing it opens its box. Pressing it again closes the box and clears it.
  const EXTRAS = [
    { label: 'Theme', icon: 'palette', control: theme },
    { label: 'Favourite detail', icon: 'star', control: favourite, hint: 'The thing people shouldn’t miss' },
    { label: 'Accessibility', icon: 'access', control: accessibility },
    { label: 'Parking', icon: 'parking', control: parking },
    { label: 'Years running', icon: 'calendar', control: yearsRunning, owner: true },
    { label: 'Setup time', icon: 'clock', control: setupTime, owner: true },
    { label: 'Anything else', icon: 'note', control: desc, fieldLabel: 'Anything else visitors should know?', hint: 'You can use **bold**, *italics*, links, and lines starting with - for a list.' },
  ];
  const extraBoxes = h('div', { class: 'extra-boxes' });
  for (const x of EXTRAS) {
    x.field = field(x.fieldLabel || x.label, x.control, { hint: x.hint });
    x.field.hidden = true;
    x.button = h('button', { class: 'extra-toggle', type: 'button', 'aria-pressed': 'false' },
      icon(x.icon), h('span', null, x.label));
    x.button.addEventListener('click', () => setExtra(x, x.field.hidden));
    extraBoxes.append(x.field);
  }
  const extraButtons = h('div', { class: 'extra-toggles' }, EXTRAS.map((x) => x.button));
  function setExtra(x, open, { focus = true } = {}) {
    x.field.hidden = !open;
    x.button.setAttribute('aria-pressed', String(open));
    if (open) { if (focus) x.control.focus(); } else x.control.value = '';
  }
  const turnstileSlot = h('div', { class: 'turnstile' });

  const sections = {
    about: h('section', { class: 'step' },
      field('Display name', title),
      h('fieldset', { class: 'fieldset' }, h('legend', null, 'Whose display is this?'), relationship)),
    where: h('section', { class: 'step' },
      addressFields,
      h('div', { class: 'loc-box' }, locStatus, h('div', { class: 'row' }, setPinBtn, myLocBtn, placeBtn))),
    display: h('section', { class: 'step' },
      h('fieldset', { class: 'fieldset' }, h('legend', null, 'Which best describes the display?'), displayType),
      h('fieldset', { class: 'fieldset' }, h('legend', null, 'What will visitors find?', h('em', { class: 'optional' }, ' choose any')), features),
      donationField,
      radioField,
      h('div', { class: 'field' }, h('span', null, 'Photo'), drop)),
    when: h('section', { class: 'step' },
      h('p', { class: 'step-note' }, 'Leave anything you’re not sure about blank.'),
      h('div', { class: 'field-row' }, field('First night', startDate), field('Last night', endDate)),
      h('div', { class: 'field-row' }, field('Lights on', lightsOn), field('Lights off', lightsOff))),
    extras: h('section', { class: 'step' },
      h('p', { class: 'step-note' }, 'Add any that help people plan a visit. They’re all optional.'),
      extraButtons,
      extraBoxes,
      turnstileSlot,
      h('p', { class: 'legal-note' }, 'By submitting, you agree to the ',
        h('a', { href: '/terms', target: '_blank' }, 'terms of use'), ' and confirm you can share this photo. The ',
        h('a', { href: '/privacy', target: '_blank' }, 'privacy policy'), ' explains what’s shown publicly.')),
  };

  const progress = h('ol', { class: 'steps', 'aria-label': 'Progress' },
    STEPS.map((s, i) => h('li', { style: `--c: var(--${['red', 'amber', 'green', 'blue', 'pink'][i]})` },
      h('span', { class: 'step-bulb', 'aria-hidden': 'true' }), h('span', { class: 'step-name' }, s.short))));
  const stepLabel = h('p', { class: 'step-count' });
  const heading = h('h2', { class: 'panel-title', tabindex: '-1' });
  const notice = h('p', { class: 'notice', 'aria-live': 'polite' });
  const backBtn = h('button', { class: 'btn', type: 'button' }, 'Back');
  const nextBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Next');
  const cancelBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: cancelAdd }, 'Cancel');

  const form = h('form', { class: 'add-form', novalidate: true },
    Object.values(sections), notice,
    h('div', { class: 'form-actions' }, backBtn, nextBtn, cancelBtn));

  // Beside the form on wide screens: the display as it'll look on the map, filled in as they go.
  const previewBody = h('article', { class: 'detail add-preview-card' });
  const preview = h('aside', { class: 'add-preview', 'aria-label': 'Preview of your display' },
    h('p', { class: 'add-preview-label' }, 'How it’ll look on the map'), previewBody);
  els.panelBody.replaceChildren(h('div', { class: 'add-layout' },
    h('div', { class: 'wizard' }, progress, stepLabel, heading, form), preview));

  // ----- Behaviour
  const value = (name) => form.querySelector(`input[name="${name}"]:checked`)?.value || '';
  const isOwner = () => value('relationship') === 'owner';
  const collectsForCharity = () => Boolean(form.querySelector('input[name="features"][value="charity"]')?.checked);
  const wantsRadio = () => value('displayType') === 'light_show' || form.querySelector('input[name="features"][value="music"]')?.checked;

  function refreshConditional() {
    radioField.hidden = !wantsRadio();
    donationField.hidden = !collectsForCharity();
    for (const x of EXTRAS.filter((e) => e.owner)) {
      x.button.hidden = !isOwner();
      if (!isOwner() && !x.field.hidden) setExtra(x, false);
    }
    title.placeholder = isOwner() ? 'e.g. The Reindeer Paddock' : 'e.g. Reindeer house on Smith St';
  }
  form.addEventListener('change', refreshConditional);

  function renderPreview() {
    const checked = (name) => form.querySelector(`input[name="${name}"]:checked`)?.value || '';
    const d = {
      relationship: checked('relationship'),
      displayType: checked('displayType'),
      features: [...form.querySelectorAll('input[name="features"]:checked')].map((c) => c.value),
      radioFreq: radioField.hidden ? '' : radioFreq.value.trim(),
      donationUrl: donationField.hidden ? '' : donationUrl.value.trim(),
      startDate: startDate.value, endDate: endDate.value, lightsOn: lightsOn.value, lightsOff: lightsOff.value,
      theme: theme.value.trim(), favouriteDetail: favourite.value.trim(), accessibility: accessibility.value.trim(),
      parking: parking.value.trim(), setupTime: isOwner() ? setupTime.value.trim() : '',
      yearsRunning: isOwner() && Number(yearsRunning.value) > 0 ? Number(yearsRunning.value) : null,
    };
    const place = [suburb.value.trim(), stateSel.value].filter(Boolean).join(', ');
    previewBody.replaceChildren(...[
      previewUrl
        ? h('div', { class: 'photo photo--preview is-loaded' }, h('img', { src: previewUrl, alt: '' }))
        : h('div', { class: 'add-preview-photo' },
          h('div', { class: 'street-hero', 'aria-hidden': 'true' }, Array.from({ length: 9 }, () => h('i'))),
          h('span', null, 'Your photo goes here')),
      h('h2', { class: 'detail-title' }, title.value.trim() || 'Your display’s name'),
      h('p', { class: 'place' }, place || 'Suburb, state'),
      ...detailSections(d, cfg),
      desc.value.trim() ? h('section', { class: 'detail-block' }, h('h3', null, 'More info'), mdBlock(desc.value.trim())) : null,
    ].filter(Boolean));
  }
  let previewFrame = 0;
  const queuePreview = () => { if (!previewFrame) previewFrame = requestAnimationFrame(() => { previewFrame = 0; renderPreview(); }); };
  form.addEventListener('input', queuePreview);
  form.addEventListener('change', queuePreview);

  let previewUrl;
  photoInput.addEventListener('change', () => {
    const file = photoInput.files[0];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!file) return;
    previewUrl = URL.createObjectURL(file);
    drop.replaceChildren(
      h('span', null, h('img', { src: previewUrl, alt: 'Chosen photo' }), h('span', { class: 'change' }, 'Choose a different photo')),
      photoInput);
    queuePreview();
  });

  function setNotice(msg, focusEl) {
    notice.textContent = msg || '';
    notice.className = msg ? 'notice is-error' : 'notice';
    if (focusEl) focusEl.focus();
  }

  // Location helpers
  function setLocating(on) {
    locating = on;
    sections.where.classList.toggle('is-locating', on);
    els.crosshair.hidden = !on;
    setPinBtn.hidden = !on;
    myLocBtn.hidden = !on;
    placeBtn.hidden = on;
    els.panel.classList.toggle('is-compact', on && !DESKTOP.matches);
    if (on) {
      clearPin();
      positionCrosshair();
      locStatus.className = 'loc-status';
      locStatus.textContent = 'Move the map until the pin sits on the house, or tap the house.';
    }
  }

  // ----- Filling the address in from the pin
  // Fields filled in from the map are marked; typing in a field unmarks it. Only empty or
  // still-marked fields get replaced, so nothing the person typed is ever overwritten.
  const addressInputs = { street, suburb, state: stateSel, postcode };
  for (const el of Object.values(addressInputs)) {
    el.addEventListener('input', () => { delete el.dataset.auto; });
  }
  let lookupSeq = 0;
  async function fillFromPin(latlng) {
    const seq = ++lookupSeq;
    locStatus.className = 'loc-status is-set';
    locStatus.textContent = 'Pin set. Looking up the address…';
    let place;
    try {
      place = await api(`/api/reverse?lat=${latlng.lat.toFixed(6)}&lng=${latlng.lng.toFixed(6)}`);
    } catch (err) {
      if (seq === lookupSeq) locStatus.textContent = `Pin set. ${err.message}`;
      return;
    }
    if (seq !== lookupSeq || !sections.where.isConnected) return; // a newer pin, or the form closed
    if (place.inAu === false) {
      locStatus.className = 'loc-status';
      locStatus.textContent = 'That spot looks like it’s outside Australia. Move the pin onto the house.';
      return;
    }
    const values = { street: place.street, suburb: place.suburb, state: place.state, postcode: place.postcode };
    let filled = 0;
    for (const [key, el] of Object.entries(addressInputs)) {
      const v = values[key];
      if (!v || (el.value.trim() && !el.dataset.auto)) continue;
      if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === v)) continue;
      el.value = v;
      el.dataset.auto = '1';
      filled++;
    }
    const streetFilled = Boolean(street.dataset.auto) && street.value === values.street;
    if (streetFilled && !place.exact) {
      locStatus.textContent = 'Pin set. We filled in the street but couldn’t find the house number, so add it above.';
      street.focus({ preventScroll: true });
    } else if (streetFilled) {
      locStatus.textContent = 'Pin set and address filled in. Check it’s right, and edit it if not.';
    } else if (filled) {
      locStatus.textContent = 'Pin set. Check the address above still matches.';
    } else {
      locStatus.textContent = 'Pin set. Drag it if it’s not quite right.';
    }
  }

  function setPin(latlng, message, { lookup = true } = {}) {
    setLocating(false);
    clearPin();
    state.pin = latlng;
    state.pinMarker = L.marker(latlng, { icon: markerIcon('amber'), draggable: true, keyboard: true, title: 'Display location (drag to adjust)' }).addTo(map);
    state.pinMarker.on('dragend', () => {
      state.pin = state.pinMarker.getLatLng();
      fillFromPin(state.pin);
    });
    locStatus.className = 'loc-status is-set';
    locStatus.textContent = message;
    placeBtn.textContent = 'Move the pin';
    if (lookup) fillFromPin(latlng);
  }

  async function findOnMap() {
    const s = street.value.trim();
    if (!s || !suburb.value.trim()) return setNotice('Enter the street address and suburb first.', s ? suburb : street);
    setNotice('');
    findBtn.disabled = true;
    locStatus.className = 'loc-status';
    locStatus.textContent = 'Looking up the address…';
    const area = [suburb.value.trim(), stateSel.value, postcode.value.trim()].filter(Boolean).join(' ');
    try {
      let { results } = await api(`/api/geocode?q=${encodeURIComponent(`${s}, ${area}`)}`);
      const best = results.find((r) => r.exact) || results[0];
      if (best) {
        if (!postcode.value && best.postcode) postcode.value = best.postcode;
        if (!stateSel.value && best.state) stateSel.value = best.state;
        focusOn([best.lat, best.lng], best.exact ? 19 : 17);
        setPin(L.latLng(best.lat, best.lng), best.exact
          ? 'Found it. Drag the pin if it’s not on the right house.'
          : 'We found the street but not the house number. Drag the pin onto the house.', { lookup: false });
        return;
      }
      // Couldn't find the street: centre on the suburb and let them place the pin.
      ({ results } = await api(`/api/geocode?q=${encodeURIComponent(area)}`));
      if (results[0]) focusOn([results[0].lat, results[0].lng], 16);
      setLocating(true);
      locStatus.textContent = 'We couldn’t find that address on the map. Move the map until the pin sits on the house.';
    } catch (err) {
      locStatus.textContent = err.message;
    } finally {
      findBtn.disabled = false;
    }
  }
  findBtn.addEventListener('click', findOnMap);
  placeBtn.addEventListener('click', () => {
    const at = state.pin;
    setLocating(true);
    if (at) focusOn(at, Math.max(map.getZoom(), 17));
    else if (map.getZoom() < 15) toast('Zoom in close so the pin lands on the right house');
  });
  setPinBtn.addEventListener('click', () => {
    if (map.getZoom() < 15) return toast('Zoom in closer first so the pin lands on the house');
    setPin(map.containerPointToLatLng(visibleCenter()), 'Pin set.');
  });
  // While placing the pin, tapping the map drops it there.
  state.onMapClick = (e) => {
    if (!locating) return;
    if (map.getZoom() < 15) return toast('Zoom in closer first so the pin lands on the house');
    setPin(e.latlng, 'Pin set.');
  };
  myLocBtn.addEventListener('click', () => locateMe(18));

  // Step validation (the server checks everything again)
  function validate(id) {
    if (id === 'about') {
      if (title.value.trim().length < 3) return ['Give the display a name of at least 3 characters.', title];
      if (!value('relationship')) return ['Tell us whether this is your display or one you visited.', relationship.querySelector('input')];
    }
    if (id === 'where') {
      const s = street.value.trim();
      if (!STREET_WITH_NUMBER.test(s) && !LOT_ONLY.test(s)) return ['Include the street number, like 12 Smith Street.', street];
      if (suburb.value.trim().length < 2) return ['Enter the suburb or town.', suburb];
      if (!stateSel.value) return ['Choose the state or territory.', stateSel];
      if (postcode.value.trim() && !/^\d{4}$/.test(postcode.value.trim())) return ['Postcodes have 4 digits.', postcode];
      if (!state.pin) return ['Put the pin on the map: use Find on map, or place it yourself.', findBtn];
    }
    if (id === 'display') {
      if (!value('displayType')) return ['Choose which best describes the display.', displayType.querySelector('input')];
      const f = radioFreq.value.trim().replace(/\s*(fm|mhz)$/i, '');
      if (!radioField.hidden && f && !(Number(f) >= 87.5 && Number(f) <= 108)) return ['Enter an FM frequency between 87.5 and 108, like 88.1.', radioFreq];
      const link = donationUrl.value.trim().replace(/\s+/g, '');
      if (!donationField.hidden && link && !safeUrl(/^[a-z][a-z0-9+.-]*:/i.test(link) ? link : `https://${link}`)) {
        return ['Enter the donation page’s web address, like https://example.org/donate.', donationUrl];
      }
      if (!photoInput.files[0]) return ['Add a photo of the lights.', photoInput];
    }
    if (id === 'when') {
      if (startDate.value && endDate.value && endDate.value < startDate.value) return ['The last night is before the first night.', endDate];
    }
    if (id === 'extras' && isOwner() && yearsRunning.value) {
      const n = Number(yearsRunning.value);
      if (!Number.isInteger(n) || n < 1 || n > 99) return ['Years running should be a whole number, like 5.', yearsRunning];
    }
    return null;
  }

  function showStep(i, { focus = true } = {}) {
    step = i;
    const { id, title: stepTitle } = STEPS[i];
    for (const [key, el] of Object.entries(sections)) el.hidden = key !== id;
    // The form fills the page, except while placing the pin, when the map needs to be seen.
    els.panel.classList.toggle('is-page', id !== 'where');
    [...progress.children].forEach((li, n) => {
      li.classList.toggle('is-done', n < i);
      li.classList.toggle('is-current', n === i);
      if (n === i) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    stepLabel.textContent = `Step ${i + 1} of ${STEPS.length}`;
    heading.textContent = stepTitle;
    backBtn.hidden = i === 0;
    nextBtn.textContent = i === STEPS.length - 1 ? 'Submit for review' : 'Next';
    setNotice('');
    if (id !== 'where' && locating) setLocating(false);
    if (id === 'where' && state.pin) focusOn(state.pin, Math.max(map.getZoom(), 17));
    if (id === 'extras') mountTurnstile();
    refreshConditional();
    els.panelBody.scrollTop = 0;
    if (focus) heading.focus({ preventScroll: true });
  }

  function mountTurnstile() {
    if (!state.config.turnstileSiteKey || state.turnstileWidget != null) return;
    loadTurnstile().then((ts) => {
      if (!turnstileSlot.isConnected) return;
      state.turnstileWidget = ts.render(turnstileSlot, { sitekey: state.config.turnstileSiteKey, theme: 'dark', size: 'flexible' });
    }).catch((err) => setNotice(err.message));
  }

  backBtn.addEventListener('click', () => showStep(step - 1));

  const FIELD_STEP = {
    title: 'about', relationship: 'about',
    street: 'where', suburb: 'where', state: 'where', postcode: 'where', location: 'where',
    displayType: 'display', features: 'display', radioFreq: 'display', donationUrl: 'display', photo: 'display',
    startDate: 'when', endDate: 'when', lightsOn: 'when', lightsOff: 'when',
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const problem = validate(STEPS[step].id);
    if (problem) return setNotice(...problem);
    if (step < STEPS.length - 1) return showStep(step + 1);

    let token = '';
    if (state.config.turnstileSiteKey) {
      token = window.turnstile?.getResponse(state.turnstileWidget) || '';
      if (!token) return setNotice('Complete the spam check above, then submit again.');
    }

    nextBtn.disabled = true;
    nextBtn.textContent = 'Uploading…';
    try {
      const fd = new FormData();
      const add = (k, v) => fd.append(k, typeof v === 'string' ? v.trim() : v);
      add('title', title.value);
      add('relationship', value('relationship'));
      add('street', street.value);
      add('suburb', suburb.value);
      add('state', stateSel.value);
      add('postcode', postcode.value);
      add('lat', state.pin.lat.toFixed(6));
      add('lng', state.pin.lng.toFixed(6));
      add('displayType', value('displayType'));
      add('features', JSON.stringify([...form.querySelectorAll('input[name="features"]:checked')].map((c) => c.value)));
      add('radioFreq', radioField.hidden ? '' : radioFreq.value);
      add('donationUrl', donationField.hidden ? '' : donationUrl.value);
      add('startDate', startDate.value);
      add('endDate', endDate.value);
      add('lightsOn', lightsOn.value);
      add('lightsOff', lightsOff.value);
      add('theme', theme.value);
      add('favouriteDetail', favourite.value);
      add('accessibility', accessibility.value);
      add('parking', parking.value);
      add('yearsRunning', isOwner() ? yearsRunning.value : '');
      add('setupTime', isOwner() ? setupTime.value : '');
      add('description', desc.value);
      add('cf-turnstile-response', token);
      fd.append('photo', await shrinkForUpload(photoInput.files[0]));
      const res = await api('/api/displays', { method: 'POST', form: fd });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (!form.isConnected) {
        toast('Thanks, your display is in the queue for a moderator.');
        return;
      }
      showSubmitted(isOwner(), res);
    } catch (err) {
      if (!form.isConnected) return toast(err.message);
      const target = FIELD_STEP[err.field];
      if (target) showStep(STEPS.findIndex((s) => s.id === target), { focus: false });
      const el = err.field && form.querySelector(`[name="${err.field}"]`);
      setNotice(err.message, el);
      if (state.turnstileWidget != null) window.turnstile?.reset(state.turnstileWidget);
      nextBtn.disabled = false;
      nextBtn.textContent = step === STEPS.length - 1 ? 'Submit for review' : 'Next';
    }
  });

  showStep(0, { focus: false });
  renderPreview();
  title.focus({ preventScroll: true });
}

function cancelAdd() {
  dropTurnstile();
  setMode('browse');
  renderBrowse();
}

function showSubmitted(isOwner, res = {}) {
  clearPin();
  dropTurnstile();
  els.panel.classList.remove('is-form');
  els.panelBody.replaceChildren(h('div', { class: 'success page-wrap' },
    h('div', { class: 'success-art', 'aria-hidden': 'true' },
      h('span', { class: 'success-elf' }, svg(art.elfGift)),
      h('span', { class: 'success-gift' }, svg(art.present('red'))),
      h('span', { class: 'success-gift success-gift--small' }, svg(art.present('blue')))),
    h('h2', null, isOwner ? 'Thanks, your lights are in the queue' : 'Thanks for sharing this display'),
    h('p', null, 'A moderator will check it. Once it’s approved, it shows up on the map for everyone.'),
    res.editUrl ? editLinkBox(res) : null,
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { setMode('browse'); renderBrowse(); } }, 'Back to the map'),
    snowbank(),
  ));
}

/** The owner's private edit link: copy it, or have it emailed. */
function editLinkBox({ id, editUrl, canEmail }) {
  const link = h('input', { class: 'input edit-link-url', type: 'text', readonly: true, value: editUrl, 'aria-label': 'Your edit link' });
  link.addEventListener('focus', () => link.select());
  const copyBtn = h('button', { class: 'btn', type: 'button' }, icon('copy'), 'Copy link');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(editUrl);
      toast('Edit link copied');
    } catch {
      link.focus();
      toast('Press Ctrl+C (or hold and choose Copy) to copy the link');
    }
  });

  let emailPart = null;
  if (canEmail) {
    const email = h('input', { class: 'input', type: 'email', name: 'email', maxlength: 200, autocomplete: 'email', inputmode: 'email', placeholder: 'you@example.com', required: true, 'aria-label': 'Your email' });
    const sendBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('mail'), 'Email me the link');
    const status = h('p', { class: 'notice', 'aria-live': 'polite' });
    emailPart = h('form', { class: 'edit-link-email', novalidate: true }, h('div', { class: 'edit-link-row' }, email, sendBtn), status);
    emailPart.addEventListener('submit', async (e) => {
      e.preventDefault();
      const value = email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(value)) {
        status.className = 'notice is-error';
        status.textContent = 'That email address doesn’t look right.';
        email.focus();
        return;
      }
      sendBtn.disabled = true;
      try {
        const token = new URLSearchParams(new URL(editUrl).hash.slice(1)).get('t');
        await api(`/api/edit/${id}/email`, { method: 'POST', body: { email: value }, headers: { 'X-Edit-Token': token } });
        status.className = 'notice is-ok';
        status.textContent = `Sent to ${value}. We’ll also email you when it’s on the map.`;
      } catch (err) {
        status.className = 'notice is-error';
        status.textContent = err.message;
        sendBtn.disabled = false;
      }
    });
  }

  return h('section', { class: 'edit-link-box' },
    h('span', { class: 'edit-link-icon', 'aria-hidden': 'true' }, icon('mail')),
    h('div', { class: 'edit-link-body' },
      h('h3', null, 'Your edit link'),
      h('p', null, 'Use it to change your hours, dates or photo, or take the display down. Keep it private: anyone with it can edit your display.'),
      h('div', { class: 'edit-link-row' }, link, copyBtn),
      emailPart));
}

els.addBtn.addEventListener('click', openAdd);
document.getElementById('panelAdd').addEventListener('click', openAdd);
map.on('click', (e) => state.onMapClick?.(e));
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

let searchSeq = 0;
els.searchForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = els.searchInput.value.trim();
  if (q.length < 3) return;
  const seq = ++searchSeq;
  els.searchResults.hidden = false;
  els.searchResults.replaceChildren(h('p', { class: 'search-empty' }, 'Searching…'));
  positionResults();
  try {
    const { results } = await api(`/api/geocode?q=${encodeURIComponent(q)}`);
    if (seq !== searchSeq) return;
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
    if (seq !== searchSeq) return;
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

await loadMine();
try { state.trail = parseTrail(localStorage.getItem(TRAIL_KEY)); } catch { state.trail = []; }
if (state.mode === 'browse' && state.trail.length) renderBrowse();

const params = new URLSearchParams(location.search);
const deepLink = Number(params.get('d'));
const streetLink = Number(params.get('s'));
// ?top on its own starts on the visitor's state; ?top=all is all of Australia; ?top=VIC a state.
if (params.has('top')) {
  const top = String(params.get('top') || '').toUpperCase();
  openLeaderboard(top === 'ALL' ? '' : top || null, params.get('suburb') || '');
}
if (deepLink) {
  if (state.byId.has(deepLink)) {
    const d = state.byId.get(deepLink);
    if (params.get('src') === 'sign') state.fromSign = deepLink;
    map.setView([d.lat, d.lng], 17, { animate: false });
    openDetail(deepLink);
  } else {
    history.replaceState(null, '', '/');
    toast('That display isn’t on this season’s map');
  }
} else if (streetLink) {
  if (state.streetById.has(streetLink)) {
    const s = state.streetById.get(streetLink);
    map.setView([s.lat, s.lng], 16, { animate: false });
    openStreet(streetLink);
  } else {
    history.replaceState(null, '', '/');
    toast('That light street isn’t on this season’s map');
  }
} else if (params.has('trail')) {
  const shared = parseTrail(params.get('trail')).filter((k) => trailStop(k));
  if (shared.length && shared.join('.') !== state.trail.join('.')) {
    state.trail = shared;
    saveTrail();
    toast('Here’s the lights trail that was shared with you');
  }
  openTrail();
}

santaLink();
setInterval(() => santaLink(), 60_000); // the live dot turns on at take-off

setInterval(() => {
  if (document.visibilityState === 'visible') loadDisplays().catch(() => {});
}, 5 * 60 * 1000);
