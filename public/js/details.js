// Formatting a display's details for people: hours, dates, "on now", features, extras.
import { h, icon } from './dom.js';
import { safeUrl } from './md.js';

export { formatTime, formatDate, hoursText, datesText, liveStatus, addressText, slugify, areaPath } from './format.js';
import { hoursText, datesText } from './format.js';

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

  // Collecting for charity, with somewhere to give: a big, friendly button.
  const donate = d.features?.includes('charity') && d.donationUrl ? safeUrl(d.donationUrl) : null;
  if (donate) {
    let site = '';
    try { site = new URL(donate).hostname.replace(/^www\./, ''); } catch { /* shown without it */ }
    out.push(h('section', { class: 'donate' },
      h('a', { class: 'donate-btn', href: donate, target: '_blank', rel: 'noopener nofollow ugc' },
        h('span', { class: 'donate-heart' }, icon('heart')),
        h('span', { class: 'donate-text' },
          h('strong', null, 'Donate to their charity'),
          h('small', null, site ? `Opens ${site}` : 'Opens the donation page')),
        h('span', { class: 'donate-go' }, icon('external'))),
      h('p', { class: 'donate-note' }, 'The link was added with this display. Lights Down Under doesn’t take or handle donations.')));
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
