// Everything a display can describe about itself: labels, allowed values and validation.
// Labels are sent to the browser via /api/config so the form and the API never disagree.

export const RELATIONSHIPS = {
  owner: { label: 'This is my display', hint: 'I create or organise it' },
  visitor: { label: 'I visited this display', hint: 'I’d like to share what I saw' },
};

export const DISPLAY_TYPES = {
  footpath: { label: 'View from the footpath', hint: 'Best enjoyed from the street' },
  walk_in: { label: 'View and walk in', hint: 'Visitors can walk into the yard or through the display' },
  light_show: { label: 'Computerised light show', hint: 'Lights choreographed to music' },
};

export const FEATURES = {
  effects: 'Snow, smoke or bubbles',
  inflatables: 'Inflatables',
  window: 'Window display',
  music: 'Music',
  house: 'Decorated house',
  yard: 'Decorated yard',
  village: 'Christmas village or train',
  workshop: 'Santa’s workshop',
  santa: 'Santa visits',
  nativity: 'Nativity scene',
  animated: 'Moving figures',
  tunnel: 'Light tunnel',
  photo: 'Photo spot',
  charity: 'Charity collection',
};

export const STATES = ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'];

export const STATE_TIMEZONES = {
  NSW: 'Australia/Sydney', ACT: 'Australia/Sydney', VIC: 'Australia/Melbourne', TAS: 'Australia/Hobart',
  QLD: 'Australia/Brisbane', SA: 'Australia/Adelaide', NT: 'Australia/Darwin', WA: 'Australia/Perth',
};

// "12 Smith St", "12A Smith St", "3/45 Smith St", "Unit 3, 45 Smith St", "Lot 7 Smith Rd", "12-14 Smith St"
const STREET_WITH_NUMBER = /^\s*(?:(?:unit|apt|flat|shop|lot)\s*\d+[a-z]?\s*[,/]?\s*)?\d+[a-z]?(?:\s*[/-]\s*\d+[a-z]?)?\s+[a-z]/i;
const LOT_ONLY = /^\s*lot\s*\d+[a-z]?\s+[a-z]/i;

export const cleanText = (value, max) =>
  String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, max);

class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

function parseFeatures(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw || '[]'); } catch { throw new FieldError('features', 'Choose what visitors will find from the list.'); }
  }
  if (!Array.isArray(list)) list = [];
  return [...new Set(list.map(String).filter((f) => f in FEATURES))];
}

/** "88.1", "88.1 FM", "88.1fm", "88.1 MHz" -> "88.1" */
export function parseRadio(raw) {
  const s = cleanText(raw, 20);
  if (!s) return null;
  const m = s.match(/^(\d{2,3}(?:\.\d{1,2})?)\s*(?:fm|mhz)?$/i);
  const f = m ? Number(m[1]) : NaN;
  if (!(f >= 87.5 && f <= 108)) {
    throw new FieldError('radioFreq', 'Enter an FM frequency between 87.5 and 108, like 88.1.');
  }
  return f.toFixed(1);
}

/**
 * A donation page link. "www.example.org/give" gets https:// added; anything that isn't an
 * http(s) web address is refused.
 */
export function parseDonationUrl(raw) {
  let s = cleanText(raw, 300).replace(/\s+/g, '');
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  let url;
  try { url = new URL(s); } catch { url = null; }
  if (!url || !['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.') || url.username || url.password) {
    throw new FieldError('donationUrl', 'Enter the donation page’s web address, like https://example.org/donate.');
  }
  return url.href;
}

/**
 * Validates a submission's details (everything except title, location and photo).
 * Returns column values ready for the database, or throws FieldError.
 */
export function parseDetails(f) {
  const relationship = String(f.relationship ?? '');
  if (!(relationship in RELATIONSHIPS)) throw new FieldError('relationship', 'Tell us whether this is your display or one you visited.');

  const street = cleanText(f.street, 120);
  if (!street) throw new FieldError('street', 'Enter the street address.');
  if (!STREET_WITH_NUMBER.test(street) && !LOT_ONLY.test(street)) {
    throw new FieldError('street', 'Include the street number, like 12 Smith Street.');
  }
  const suburb = cleanText(f.suburb, 60);
  if (suburb.length < 2) throw new FieldError('suburb', 'Enter the suburb or town.');
  const state = String(f.state ?? '').toUpperCase();
  if (!STATES.includes(state)) throw new FieldError('state', 'Choose the state or territory.');
  const postcode = cleanText(f.postcode, 4);
  if (postcode && !/^\d{4}$/.test(postcode)) throw new FieldError('postcode', 'Postcodes have 4 digits.');

  const displayType = String(f.displayType ?? '');
  if (!(displayType in DISPLAY_TYPES)) throw new FieldError('displayType', 'Choose which best describes the display.');

  const features = parseFeatures(f.features);
  const radioFreq = parseRadio(f.radioFreq);
  // The link only means something while the display says it collects for charity.
  const donationUrl = features.includes('charity') ? parseDonationUrl(f.donationUrl) : null;

  const startDate = cleanText(f.startDate, 10) || null;
  const endDate = cleanText(f.endDate, 10) || null;
  if (startDate && !isDate(startDate)) throw new FieldError('startDate', 'Enter a valid start date.');
  if (endDate && !isDate(endDate)) throw new FieldError('endDate', 'Enter a valid end date.');
  if (startDate && endDate && endDate < startDate) throw new FieldError('endDate', 'The end date is before the start date.');

  const lightsOn = cleanText(f.lightsOn, 5) || null;
  const lightsOff = cleanText(f.lightsOff, 5) || null;
  if (lightsOn && !isTime(lightsOn)) throw new FieldError('lightsOn', 'Enter a valid time the lights come on.');
  if (lightsOff && !isTime(lightsOff)) throw new FieldError('lightsOff', 'Enter a valid time the lights go off.');

  let yearsRunning = null;
  const isOwner = relationship === 'owner';
  if (isOwner && String(f.yearsRunning ?? '').trim()) {
    yearsRunning = Number(f.yearsRunning);
    if (!Number.isInteger(yearsRunning) || yearsRunning < 1 || yearsRunning > 99) {
      throw new FieldError('yearsRunning', 'Years running should be a whole number, like 5.');
    }
  }

  return {
    relationship,
    street,
    suburb,
    state,
    postcode: postcode || null,
    display_type: displayType,
    features: JSON.stringify(features),
    radio_freq: radioFreq,
    donation_url: donationUrl,
    start_date: startDate,
    end_date: endDate,
    lights_on: lightsOn,
    lights_off: lightsOff,
    theme: cleanText(f.theme, 60) || null,
    setup_time: isOwner ? cleanText(f.setupTime, 60) || null : null,
    years_running: yearsRunning,
    accessibility: cleanText(f.accessibility, 120) || null,
    parking: cleanText(f.parking, 120) || null,
    favourite_detail: cleanText(f.favouriteDetail, 200) || null,
  };
}

/** Columns -> camelCase fields for API responses. */
export function detailsFromRow(row) {
  let features = [];
  try { features = JSON.parse(row.features || '[]'); } catch { /* ignore */ }
  return {
    relationship: row.relationship,
    street: row.street,
    postcode: row.postcode,
    displayType: row.display_type,
    features,
    radioFreq: row.radio_freq,
    donationUrl: row.donation_url,
    startDate: row.start_date,
    endDate: row.end_date,
    lightsOn: row.lights_on,
    lightsOff: row.lights_off,
    timezone: STATE_TIMEZONES[row.state] || 'Australia/Sydney',
    theme: row.theme,
    setupTime: row.setup_time,
    yearsRunning: row.years_running,
    accessibility: row.accessibility,
    parking: row.parking,
    favouriteDetail: row.favourite_detail,
  };
}

export { FieldError };
