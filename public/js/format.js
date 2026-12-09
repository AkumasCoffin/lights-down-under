// Formatting a display's hours, dates and address. No DOM here: the server uses it too.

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

export const toMinutes = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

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


/** 'Tamworth' -> 'tamworth', 'St Kilda East' -> 'st-kilda-east' (for /nsw/tamworth pages). */
export function slugify(text) {
  return String(text || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function areaPath(state, suburb) {
  return `/${String(state).toLowerCase()}${suburb ? `/${slugify(suburb)}` : ''}`;
}
