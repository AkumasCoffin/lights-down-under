// Owner edit page, opened from the link in their email: /edit/#d=123&t=<token>
// The token is moved out of the address bar into this tab's session storage straight away,
// and only ever sent to the server in the X-Edit-Token header.
import { h, api } from './dom.js';
import { mountFestoon } from './lights.js';
import { photoEl } from './photo.js';

mountFestoon(document.getElementById('festoon'));
let pageConfig = {};
const main = document.getElementById('main');
const toastEl = document.getElementById('toast');
let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3500);
}

// ---------- Token ----------
const KEY = 'ldu-edit';
const fromHash = new URLSearchParams(location.hash.slice(1));
if (fromHash.get('d') && fromHash.get('t')) {
  sessionStorage.setItem(KEY, JSON.stringify({ id: Number(fromHash.get('d')), token: fromHash.get('t') }));
  history.replaceState(null, '', '/edit/');
}
let link = null;
try { link = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { link = null; }
const authHeaders = () => ({ 'X-Edit-Token': link.token });

// ---------- Small builders ----------
const input = (name, props = {}) => h('input', { class: 'input', name, autocomplete: 'off', ...props });
function field(label, control, { hint, optional } = {}) {
  return h('label', { class: 'field' },
    h('span', null, label, optional ? h('em', { class: 'optional' }, ' optional') : null),
    hint ? h('small', null, hint) : null,
    control);
}
function choice(name, value, label, hint, checked) {
  return h('label', { class: 'choice' },
    h('input', { type: 'radio', name, value, checked }),
    h('span', { class: 'choice-text' }, h('strong', null, label), hint ? h('small', null, hint) : null));
}
const section = (title, ...children) => h('section', { class: 'edit-section' }, h('h2', null, title), ...children);

// ---------- Lost link ----------
function showResend(message) {
  const email = input('email', { type: 'email', autocomplete: 'email', required: true, placeholder: 'you@example.com' });
  const notice = h('p', { class: 'notice', 'aria-live': 'polite' });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Email me my edit link');
  const form = h('form', { class: 'add-form resend-form' }, field('The email you gave when you added your display', email), btn, notice);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    try {
      await api('/api/edit/resend', { method: 'POST', body: { email: email.value.trim() } });
      form.replaceChildren(h('p', { class: 'notice is-ok' },
        'If that address has a display on Lights Down Under, we’ve sent its edit link. Check your inbox (and spam folder).'));
    } catch (err) {
      notice.textContent = err.message;
      notice.className = 'notice is-error';
      btn.disabled = false;
    }
  });
  main.replaceChildren(
    h('h1', null, 'Edit your display'),
    h('p', { class: 'lede' }, message || 'Open the link in the email we sent when you added your display.'),
    h('h2', null, 'Lost the email?'),
    form,
  );
}

// ---------- Edit form ----------
async function start() {
  if (!link?.id || !link?.token) return showResend();
  let config;
  let d;
  try {
    [config, d] = await Promise.all([
      api('/api/config'),
      api(`/api/edit/${link.id}`, { headers: authHeaders() }),
    ]);
  } catch (err) {
    if (err.status === 403) sessionStorage.removeItem(KEY);
    return showResend(err.message);
  }
  render(config.form, config.maxUploadMb, d, config.emailEnabled);
}

function render(form, maxUploadMb, d, emailEnabled) {
  pageConfig = { form, maxUploadMb };
  const isOwner = d.relationship === 'owner';
  const title = input('title', { maxlength: 80, value: d.title });
  const street = input('street', { maxlength: 120, value: d.street || '' });
  const suburb = input('suburb', { maxlength: 60, value: d.suburb || '' });
  const state = h('select', { class: 'input', name: 'state' }, form.states.map((s) => h('option', { value: s, selected: s === d.state }, s)));
  const postcode = input('postcode', { maxlength: 4, inputmode: 'numeric', value: d.postcode || '' });

  const types = h('div', { class: 'choices', role: 'radiogroup' },
    Object.entries(form.displayTypes).map(([v, t]) => choice('displayType', v, t.label, t.hint, v === d.displayType)));
  const features = h('div', { class: 'chips' }, Object.entries(form.features).map(([v, label]) =>
    h('label', { class: 'chip' }, h('input', { type: 'checkbox', name: 'features', value: v, checked: d.features?.includes(v) }), h('span', null, label))));
  const radioFreq = input('radioFreq', { maxlength: 12, inputmode: 'decimal', value: d.radioFreq || '', placeholder: 'e.g. 88.1' });
  const donationUrl = input('donationUrl', { type: 'url', maxlength: 300, inputmode: 'url', value: d.donationUrl || '', placeholder: 'https://' });
  const donationField = field('Donation link', donationUrl, { optional: true, hint: 'The charity’s page where visitors can give. It shows as a Donate button.' });
  const charityBox = features.querySelector('input[value="charity"]');
  const showDonation = () => { donationField.hidden = !charityBox?.checked; };
  features.addEventListener('change', showDonation);
  showDonation();

  const photoInput = h('input', { type: 'file', name: 'photo', accept: 'image/jpeg,image/png,image/webp,image/*' });
  const drop = h('label', { class: 'file-drop' },
    h('span', null, 'Choose a new photo', h('br'), h('small', null, `Optional. JPEG or PNG, up to ${maxUploadMb} MB`)), photoInput);
  let previewUrl;
  photoInput.addEventListener('change', () => {
    const file = photoInput.files[0];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!file) return;
    previewUrl = URL.createObjectURL(file);
    drop.replaceChildren(h('span', null, h('img', { src: previewUrl, alt: 'New photo' }), h('span', { class: 'change' }, 'Choose a different photo')), photoInput);
  });

  const startDate = input('startDate', { type: 'date', value: d.startDate || '' });
  const endDate = input('endDate', { type: 'date', value: d.endDate || '' });
  const lightsOn = input('lightsOn', { type: 'time', value: d.lightsOn || '' });
  const lightsOff = input('lightsOff', { type: 'time', value: d.lightsOff || '' });

  const extras = {
    theme: input('theme', { maxlength: 60, value: d.theme || '' }),
    favouriteDetail: input('favouriteDetail', { maxlength: 200, value: d.favouriteDetail || '' }),
    accessibility: input('accessibility', { maxlength: 120, value: d.accessibility || '' }),
    parking: input('parking', { maxlength: 120, value: d.parking || '' }),
    yearsRunning: input('yearsRunning', { type: 'number', min: 1, max: 99, value: d.yearsRunning || '' }),
    setupTime: input('setupTime', { maxlength: 60, value: d.setupTime || '' }),
  };
  const description = h('textarea', { class: 'input', name: 'description', maxlength: 600, rows: 4 }, d.description || '');

  const notice = h('p', { class: 'notice', 'aria-live': 'polite' });
  const saveBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save changes');
  const statusLine = d.status === 'approved'
    ? h('p', { class: 'lede' }, 'It’s live on the map. ', h('a', { href: `/?d=${d.id}` }, 'See it on the map'), '. Changes show up straight away.')
    : h('p', { class: 'lede' }, 'It’s waiting for a moderator to check it. You can still make changes.');

  const formEl = h('form', { class: 'add-form edit-form', novalidate: true },
    section('Name', field('Display name', title)),
    section('Address',
      field('Street address', street, { hint: 'Include the house number. The pin on the map stays where it is; report the display from the map if the pin is wrong.' }),
      h('div', { class: 'field-row' }, field('Suburb or town', suburb), field('State', state)),
      field('Postcode', postcode, { optional: true })),
    section('The display',
      h('fieldset', { class: 'fieldset' }, h('legend', null, 'Which best describes it?'), types),
      h('fieldset', { class: 'fieldset' }, h('legend', null, 'What will visitors find?'), features),
      donationField,
      field('Radio frequency (FM)', radioFreq, { optional: true, hint: 'If the music plays on a radio transmitter' })),
    section('Photo',
      d.photo ? photoEl(d.photo, 'preview', { alt: 'Current photo' }) : null,
      h('div', { class: 'field' }, drop)),
    section('When to visit',
      h('div', { class: 'field-row' }, field('First night', startDate), field('Last night', endDate)),
      h('div', { class: 'field-row' }, field('Lights on', lightsOn), field('Lights off', lightsOff))),
    section('Extras',
      field('Theme', extras.theme, { optional: true }),
      field('Favourite detail', extras.favouriteDetail, { optional: true }),
      field('Accessibility', extras.accessibility, { optional: true }),
      field('Parking', extras.parking, { optional: true }),
      isOwner ? h('div', { class: 'field-row' },
        field('Years running', extras.yearsRunning, { optional: true }),
        field('Setup time', extras.setupTime, { optional: true })) : null,
      field('Anything else visitors should know?', description, { optional: true, hint: 'You can use **bold**, *italics*, links, and lines starting with - for a list.' })),
    notice,
    h('div', { class: 'form-actions edit-actions' }, saveBtn));

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    notice.className = 'notice';
    notice.textContent = '';
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    try {
      const fd = new FormData();
      const add = (k, v) => fd.append(k, typeof v === 'string' ? v.trim() : v);
      add('title', title.value);
      add('street', street.value);
      add('suburb', suburb.value);
      add('state', state.value);
      add('postcode', postcode.value);
      add('displayType', formEl.querySelector('input[name="displayType"]:checked')?.value || '');
      add('features', JSON.stringify([...formEl.querySelectorAll('input[name="features"]:checked')].map((c) => c.value)));
      add('radioFreq', radioFreq.value);
      add('donationUrl', donationField.hidden ? '' : donationUrl.value);
      add('startDate', startDate.value);
      add('endDate', endDate.value);
      add('lightsOn', lightsOn.value);
      add('lightsOff', lightsOff.value);
      for (const [k, el] of Object.entries(extras)) add(k, el.value);
      add('description', description.value);
      if (photoInput.files[0]) fd.append('photo', photoInput.files[0]);
      const updated = await api(`/api/edit/${d.id}`, { method: 'POST', form: fd, headers: authHeaders() });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      render(form, maxUploadMb, updated);
      toast('Saved');
    } catch (err) {
      notice.textContent = err.message;
      notice.className = 'notice is-error';
      if (err.field) formEl.querySelector(`[name="${err.field}"]`)?.focus();
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save changes';
    }
  });

  // Taking it down: two clicks, so it can't happen by accident.
  const removeBtn = h('button', { class: 'btn btn-danger', type: 'button' }, 'Take my display down');
  let armed = false;
  removeBtn.addEventListener('click', async () => {
    if (!armed) {
      armed = true;
      removeBtn.textContent = 'Click again to remove it for good';
      setTimeout(() => { armed = false; removeBtn.textContent = 'Take my display down'; }, 5000);
      return;
    }
    removeBtn.disabled = true;
    try {
      await api(`/api/edit/${d.id}`, { method: 'DELETE', headers: authHeaders() });
      sessionStorage.removeItem(KEY);
      main.replaceChildren(h('h1', null, 'Your display has been removed'),
        h('p', { class: 'lede' }, 'It’s off the map and its photo has been deleted. Thanks for sharing your lights.'),
        h('p', null, h('a', { class: 'btn', href: '/' }, 'Back to the map')));
    } catch (err) {
      toast(err.message);
      removeBtn.disabled = false;
    }
  });

  main.replaceChildren(...[
    h('h1', null, `Edit “${d.title}”`),
    statusLine,
    d.status === 'approved' ? statsSection(d) : null,
    emailEnabled && !d.hasEmail ? emailSection(d) : null,
    signSection(d),
    formEl,
    h('section', { class: 'edit-section danger-zone' },
      h('h2', null, 'Remove it from the map'),
      h('p', null, 'This deletes the display and its photo. It can’t be undone.'),
      removeBtn),
  ].filter(Boolean));
  main.querySelector('h1').focus?.({ preventScroll: true });
}

// ---------- Stats ----------
function statsSection(d) {
  const slot = h('div', { class: 'stats-grid', 'aria-busy': 'true' }, h('p', { class: 'meta' }, 'Loading…'));
  api(`/api/edit/${d.id}/stats`, { headers: authHeaders() }).then((s) => {
    const n = (x) => x.toLocaleString('en-AU');
    const tile = (label, week, season, hint) => h('div', { class: 'stat' },
      h('span', { class: 'stat-label' }, label),
      h('strong', { class: 'stat-value' }, n(week)),
      h('span', { class: 'stat-sub' }, `this week, ${n(season)} this Christmas`),
      hint ? h('small', null, hint) : null);
    slot.removeAttribute('aria-busy');
    slot.replaceChildren(
      tile('People who looked at it', s.week.views, s.season.views),
      tile('Said they’ve been', s.week.visits, s.season.visits),
      tile('New ratings', s.week.ratings, s.season.ratings, s.rating ? `Average ${s.rating.avg.toFixed(1)} stars` : 'No ratings yet'),
      tile('Scanned your yard sign', s.week.scans, s.season.scans, s.season.scans ? null : 'Print one below'),
    );
  }).catch(() => slot.replaceChildren(h('p', { class: 'meta' }, 'Stats aren’t available right now.')));
  return h('section', { class: 'edit-section stats' },
    h('h2', null, 'How it’s going'),
    h('p', { class: 'meta' }, 'Counted from the map. “This week” is the last 7 days.'),
    slot);
}

// ---------- Email the link ----------
// For owners who only copied the link: once it's emailed, they can't lose it, and we can say when it's live.
function emailSection(d) {
  const email = input('email', { type: 'email', maxlength: 200, autocomplete: 'email', inputmode: 'email', placeholder: 'you@example.com', 'aria-label': 'Your email' });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Email me the link');
  const status = h('p', { class: 'notice', 'aria-live': 'polite' });
  const form = h('form', { class: 'edit-link-email', novalidate: true }, h('div', { class: 'edit-link-row' }, email, btn), status);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(value)) {
      status.className = 'notice is-error';
      status.textContent = 'That email address doesn’t look right.';
      email.focus();
      return;
    }
    btn.disabled = true;
    try {
      await api(`/api/edit/${d.id}/email`, { method: 'POST', body: { email: value }, headers: authHeaders() });
      form.replaceWith(h('p', { class: 'notice is-ok' }, `Sent to ${value}. Keep that email, it’s your way back in.`));
    } catch (err) {
      status.className = 'notice is-error';
      status.textContent = err.message;
      btn.disabled = false;
    }
  });
  return h('section', { class: 'edit-section' },
    h('h2', null, 'Don’t lose this page'),
    h('p', null, 'Email yourself the link so you can come back and edit any time. We’ll also let you know when it’s on the map.'),
    form);
}

// ---------- Yard sign ----------
function signSection(d) {
  return h('section', { class: 'edit-section sign-section' },
    h('h2', null, 'Yard sign'),
    h('p', null, 'Print a sign for your front yard. Visitors scan the code with their phone camera to rate your lights, which helps you climb the leaderboard.'),
    d.status === 'approved' ? null : h('p', { class: 'meta' }, 'The code works once a moderator has approved your display.'),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => showSign(d) }, 'Make my yard sign'));
}

function showSign(d) {
  const page = h('div', { class: 'sign-page' },
    h('div', { class: 'sign-bulbs', 'aria-hidden': 'true' }, Array.from({ length: 11 }, () => h('i'))),
    h('p', { class: 'sign-kicker' }, 'Enjoying the lights?'),
    h('h2', { class: 'sign-title' }, 'Rate them!'),
    h('img', { class: 'sign-qr', src: `/qr/${d.id}.svg`, alt: 'QR code that opens this display on Lights Down Under', width: 400, height: 400 }),
    h('p', { class: 'sign-how' }, 'Point your phone camera here'),
    h('p', { class: 'sign-name' }, d.title),
    h('p', { class: 'sign-foot' }, h('strong', null, 'Lights Down Under'), ' ', h('span', null, location.host)),
  );
  main.replaceChildren(
    h('div', { class: 'sign-tools' },
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => render(pageConfig.form, pageConfig.maxUploadMb, d) }, 'Back to editing'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => window.print() }, 'Print'),
      h('p', { class: 'meta' }, 'Prints on one A4 page. Slip it in a plastic sleeve or laminate it so the dew doesn’t get it.')),
    page,
  );
}

start();
