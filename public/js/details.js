// Formatting a display's details for people: hours, dates, "on now", features, extras.
import { h } from './dom.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatTime(hhmm) {
  if (!hhmm) return '';
  const [h24, m] = hhmm.split(':').map(Number);
  const suffix = h24 >= 12 ? 'pm' : 'am';
  const h12 = h24 % 12 || 12;
  if (h24 === 0 && m === 0) return 'midnight';
  return m ? `${h12}:${String(m).padStart(2, '0')}${suffix}` : `${h12}${suffix}`;
}

export function formatDate(iso) {
  if (!iso) return '';
  const [, mo, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[mo - 1]}`;
}

export function hoursText(d) {
  if (d.lightsOn && d.lightsOff) return `${formatTime(d.lightsOn)} to ${formatTime(d.lightsOff)} nightly`;
  if (d.lightsOn) return `From ${formatTime(d.lightsOn)} nightly`;
  if (d.lightsOff) return `Until ${formatTime(d.lightsOff)} nightly`;
  return '';
}

export function datesText(d) {
  if (d.startDate && d.endDate) return `${formatDate(d.startDate)} to ${formatDate(d.endDate)}`;
  if (d.startDate) return `From ${formatDate(d.startDate)}`;
  if (d.endDate) return `Until ${formatDate(d.endDate)}`;
  return '';
}

/** Current date and minutes-past-midnight at the display, in its own timezone. */
function localNow(timezone, now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

const toMinutes = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/**
 * { state: 'on' | 'later' | 'finished' | 'not-started' | 'unknown', label }
 * Only says "on now" when we know the nightly hours.
 */
export function liveStatus(d, now = new Date()) {
  const { date, minutes } = localNow(d.timezone || 'Australia/Sydney', now);
  if (d.endDate && date > d.endDate) return { state: 'finished', label: 'Finished for this year' };
  if (d.startDate && date < d.startDate) return { state: 'not-started', label: `Starts ${formatDate(d.startDate)}` };
  if (!d.lightsOn || !d.lightsOff) return { state: 'unknown', label: '' };

  const on = toMinutes(d.lightsOn);
  const off = toMinutes(d.lightsOff);
  const isOn = off > on ? minutes >= on && minutes < off : minutes >= on || minutes < off; // handles past-midnight
  if (isOn) return { state: 'on', label: `On now until ${formatTime(d.lightsOff)}` };
  if (minutes < on) return { state: 'later', label: `On tonight from ${formatTime(d.lightsOn)}` };
  return { state: 'later', label: `Back on tomorrow at ${formatTime(d.lightsOn)}` };
}

export function addressText(d) {
  const line2 = [d.suburb, [d.state, d.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [d.street, line2].filter(Boolean).join(', ');
}

/** Detail sections shared by the public map and the moderation page. */
export function detailSections(d, form) {
  const types = form?.displayTypes || {};
  const features = form?.features || {};
  const out = [];

  const meta = [];
  if (d.displayType && types[d.displayType]) meta.push(h('span', { class: 'tag tag-type' }, types[d.displayType].label));
  if (d.relationship === 'visitor') meta.push(h('span', { class: 'tag' }, 'Shared by a visitor'));
  if (d.relationship === 'owner') meta.push(h('span', { class: 'tag' }, 'Shared by the owner'));
  if (meta.length) out.push(h('div', { class: 'tags' }, meta));

  const hours = hoursText(d);
  const dates = datesText(d);
  if (hours || dates) {
    out.push(h('section', { class: 'detail-block' },
      h('h3', null, 'When to visit'),
      dates ? h('p', null, dates) : null,
      hours ? h('p', null, hours) : null));
  }

  const radio = d.radioFreq ? `Tune to ${d.radioFreq} FM` : null;
  if (d.features?.length || radio) {
    out.push(h('section', { class: 'detail-block' },
      h('h3', null, 'What you’ll find'),
      d.features?.length ? h('ul', { class: 'feature-list' }, d.features.map((f) =>
        h('li', null, f === 'music' && d.radioFreq ? `Music on ${d.radioFreq} FM` : features[f] || f))) : null,
      radio && !d.features?.includes('music') ? h('p', { class: 'radio' }, radio) : null));
  }

  const extras = [
    ['Theme', d.theme],
    ['Favourite detail', d.favouriteDetail],
    ['Accessibility', d.accessibility],
    ['Parking', d.parking],
    ['Years running', d.yearsRunning ? (d.yearsRunning === 1 ? 'First year' : `${d.yearsRunning} years`) : null],
    ['Setup time', d.setupTime],
  ].filter(([, v]) => v);
  if (extras.length) {
    out.push(h('section', { class: 'detail-block' },
      h('dl', { class: 'extras' }, extras.map(([k, v]) => [h('dt', null, k), h('dd', null, String(v))]))));
  }
  return out;
}
