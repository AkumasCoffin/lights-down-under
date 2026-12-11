// Flights on the Santa Tracker map that aren't the real one: the elves' tries while they plan
// the route, and the routes visitors plan themselves.
//
// The rules: Santa flies at reindeer speed and visits each city on Christmas Eve night, between 10pm
// and 12:30am its time (when NORAD and Google have him coming). If he gets there before 10pm he waits;
// after 12:30am he's late.
import { christmasMidnight } from './santa-route.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
export const KMH = 7_500; // reindeer speed: quick, but slow enough to watch at one steady pace
/** The visiting window around a city's midnight: from 10pm on Christmas Eve to 12:30am. */
export const EARLY = 2 * HOUR;
export const ON_TIME = 30 * MIN;

/** Well-known cities, spread over the world's timezones. */
export const CITIES = [
  ['auckland', 'Auckland', 'New Zealand', -36.85, 174.76, 'Pacific/Auckland'],
  ['suva', 'Suva', 'Fiji', -18.14, 178.44, 'Pacific/Fiji'],
  ['sydney', 'Sydney', 'Australia', -33.87, 151.21, 'Australia/Sydney'],
  ['brisbane', 'Brisbane', 'Australia', -27.47, 153.03, 'Australia/Brisbane'],
  ['adelaide', 'Adelaide', 'Australia', -34.93, 138.6, 'Australia/Adelaide'],
  ['darwin', 'Darwin', 'Australia', -12.46, 130.84, 'Australia/Darwin'],
  ['perth', 'Perth', 'Australia', -31.95, 115.86, 'Australia/Perth'],
  ['tokyo', 'Tokyo', 'Japan', 35.68, 139.69, 'Asia/Tokyo'],
  ['beijing', 'Beijing', 'China', 39.9, 116.4, 'Asia/Shanghai'],
  ['singapore', 'Singapore', 'Singapore', 1.35, 103.82, 'Asia/Singapore'],
  ['bangkok', 'Bangkok', 'Thailand', 13.75, 100.5, 'Asia/Bangkok'],
  ['kathmandu', 'Kathmandu', 'Nepal', 27.72, 85.32, 'Asia/Kathmandu'],
  ['delhi', 'Delhi', 'India', 28.61, 77.21, 'Asia/Kolkata'],
  ['dubai', 'Dubai', 'United Arab Emirates', 25.2, 55.27, 'Asia/Dubai'],
  ['moscow', 'Moscow', 'Russia', 55.76, 37.62, 'Europe/Moscow'],
  ['nairobi', 'Nairobi', 'Kenya', -1.29, 36.82, 'Africa/Nairobi'],
  ['cairo', 'Cairo', 'Egypt', 30.04, 31.24, 'Africa/Cairo'],
  ['capetown', 'Cape Town', 'South Africa', -33.92, 18.42, 'Africa/Johannesburg'],
  ['paris', 'Paris', 'France', 48.86, 2.35, 'Europe/Paris'],
  ['lagos', 'Lagos', 'Nigeria', 6.52, 3.38, 'Africa/Lagos'],
  ['london', 'London', 'United Kingdom', 51.51, -0.13, 'Europe/London'],
  ['reykjavik', 'Reykjavík', 'Iceland', 64.15, -21.94, 'Atlantic/Reykjavik'],
  ['rio', 'Rio de Janeiro', 'Brazil', -22.91, -43.17, 'America/Sao_Paulo'],
  ['newyork', 'New York', 'United States', 40.71, -74.01, 'America/New_York'],
  ['mexico', 'Mexico City', 'Mexico', 19.43, -99.13, 'America/Mexico_City'],
  ['denver', 'Denver', 'United States', 39.74, -104.99, 'America/Denver'],
  ['losangeles', 'Los Angeles', 'United States', 34.05, -118.24, 'America/Los_Angeles'],
  ['anchorage', 'Anchorage', 'United States', 61.22, -149.9, 'America/Anchorage'],
  ['honolulu', 'Honolulu', 'United States', 21.31, -157.86, 'Pacific/Honolulu'],
].map(([id, name, country, lat, lng, tz]) => ({ id, name, country, lat, lng, tz }));

const byId = Object.fromEntries(CITIES.map((c) => [c.id, c]));
export const cities = (ids) => ids.map((id) => byId[id]);

const rad = Math.PI / 180;
/** Great-circle distance in km. */
export function distanceKm(a, b) {
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The real night's take-off, as on the tracker: 45 minutes before Kiritimati, the first place, reaches midnight. */
export const takeoffTime = (year) => christmasMidnight('Pacific/Kiritimati', year) - 45 * MIN;

/** Fly a route (cities in visiting order) and see how it goes. Every flight leaves the Pole at the real take-off. */
export function simulate(route, year, takeoff = takeoffTime(year)) {
  const due = route.map((c) => christmasMidnight(c.tz, year));
  const start = takeoff;
  let t = start;
  let at = { lat: 90, lng: route[0]?.lng ?? 0 };
  let km = 0;
  const legs = route.map((city, i) => {
    const d = distanceKm(at, city);
    km += d;
    const arrive = t + (d / KMH) * HOUR;
    const deliver = Math.max(arrive, due[i] - EARLY);
    const late = deliver - (due[i] + ON_TIME); // how far past 12:30am, when he's late
    const leg = { city, from: at, depart: t, arrive, deliver, due: due[i], late, onTime: late <= 0 };
    t = deliver;
    at = city;
    return leg;
  });
  // The first leg, from the Pole, isn't counted against anyone: everybody has to make it.
  const kmScored = km - (legs[0] ? distanceKm(legs[0].from, legs[0].city) : 0);
  return { legs, start, end: t, km: kmScored, onTime: legs.filter((l) => l.onTime).length };
}

/** The elves' route: follow midnight, and inside a timezone hop to the nearest city next. */
export function bestRoute(list, year) {
  const groups = new Map();
  for (const c of list) {
    const at = christmasMidnight(c.tz, year);
    if (!groups.has(at)) groups.set(at, []);
    groups.get(at).push(c);
  }
  const out = [];
  let from = { lat: 90, lng: 0 };
  for (const at of [...groups.keys()].sort((a, b) => a - b)) {
    const left = [...groups.get(at)];
    while (left.length) {
      left.sort((a, b) => distanceKm(from, a) - distanceKm(from, b));
      from = left.shift();
      out.push(from);
    }
  }
  return out;
}

/** Score out of 100: mostly for being on time, the rest for flying no further than the elves. */
export function score(sim, best) {
  const n = sim.legs.length;
  if (!n) return 0;
  const onTime = (sim.onTime / n) * 85;
  const distance = sim.km > 0 ? Math.min(1, best.km / sim.km) * 15 : 15;
  return Math.round(onTime + distance);
}

export function rating(points) {
  if (points >= 100) return 'Head Elf of Navigation';
  if (points >= 90) return 'Sleigh navigator';
  if (points >= 70) return 'Junior elf';
  if (points >= 45) return 'Rudolph is a bit lost';
  return 'Back to the workshop';
}

export function pickCities(n) {
  const pool = [...CITIES];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

// ---------- The elves planning this year's route ----------
// They don't know the route yet. They try an idea, keep the closest one so far, then tweak it
// (and now and then try something new). Every try is judged on how far he gets before he's late.
export const PLAN_CITIES = cities(['auckland', 'sydney', 'tokyo', 'beijing', 'bangkok', 'delhi', 'dubai', 'moscow', 'cairo', 'paris', 'london', 'rio', 'newyork', 'losangeles']);

/** How a try went: cities on time before the first late one (all of them if none), and the distance. */
export function judge(sim) {
  const firstLate = sim.legs.findIndex((l) => !l.onTime);
  return { reached: firstLate === -1 ? sim.legs.length : firstLate, onTime: sim.onTime, km: Math.round(sim.km), firstLate };
}

/** Is try `a` closer to a working route than `b`? Once everything's on time, shorter wins. */
export function better(a, b) {
  if (!b) return true;
  if (a.reached !== b.reached) return a.reached > b.reached;
  if (a.onTime !== b.onTime) return a.onTime > b.onTime;
  return a.km < b.km - 1;
}

const ELVES = ['Jingles', 'Tinsel', 'Pudding', 'Sprocket', 'Holly', 'Bauble', 'Snowy', 'Pavlova', 'Lamington', 'Thongs'];
const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const nearestFirst = (list) => {
  const left = [...list];
  const out = [];
  let from = { lat: 90, lng: 0 };
  while (left.length) {
    left.sort((a, b) => distanceKm(from, a) - distanceKm(from, b));
    from = left.shift();
    out.push(from);
  }
  return out;
};
// Fresh ideas, when tweaking isn't getting anywhere.
const WILD = [
  ['Alphabetical order', 'What about alphabetical order? Neat and tidy.', (l) => [...l].sort((a, b) => a.name.localeCompare(b.name))],
  ['Closest hop each time', 'Start at the city nearest the Pole and always fly to the closest one next?', nearestFirst],
  ['Australia first', 'Australia first, obviously. Then whatever.', (l) => [...l.filter((c) => c.country === 'Australia'), ...shuffle(l.filter((c) => c.country !== 'Australia'))]],
  ['West to east', 'Let’s go round the world from west to east!', (l) => [...l].sort((a, b) => a.lng - b.lng)],
  ['North to south', 'Top of the map to the bottom. Simple!', (l) => [...l].sort((a, b) => b.lat - a.lat)],
  ['Names out of a hat', 'I’ve pulled the cities out of a hat. Let’s try that order.', shuffle],
  ['By country', 'Sort them by country name. Very organised.', (l) => [...l].sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name))],
];

/** The elves' next try, given how planning has gone so far ({ attempt, best, wild }). */
export function nextIdea(state) {
  const elf = ELVES[Math.floor(Math.random() * ELVES.length)];
  const byId = new Map(PLAN_CITIES.map((c) => [c.id, c]));
  const best = state.best && state.best.ids.map((id) => byId.get(id));
  if (!best || state.attempt < 3 || Math.random() < 0.12) {
    const [short, say, make] = WILD[(state.wild = ((state.wild ?? -1) + 1)) % WILD.length];
    return { elf, short, say, route: make(PLAN_CITIES) };
  }
  const route = [...best];
  const n = route.length;
  const pick = (not) => { let j; do j = Math.floor(Math.random() * n); while (j === not); return j; };
  const late = state.best.firstLate;
  const roll = Math.random();
  if (late > 0 && roll < 0.45) {
    // He got to the city he was late to after its night: try fitting it in somewhere earlier.
    const j = Math.floor(Math.random() * late);
    const [c] = route.splice(late, 1);
    route.splice(j, 0, c);
    return { elf, short: `${c.name} sooner`, say: `We were late to ${c.name}. What if we go there before ${best[j].name}?`, route };
  }
  if (roll < 0.75) {
    const i = Math.floor(Math.random() * n);
    const [c] = route.splice(i, 1);
    const j = pick(i);
    route.splice(j, 0, c);
    const after = route[j + 1];
    return { elf, short: `Move ${c.name}`, say: after ? `Same as our closest, but ${c.name} just before ${after.name}?` : `Same as our closest, but leave ${c.name} till last?`, route };
  }
  const i = Math.floor(Math.random() * n);
  const j = pick(i);
  [route[i], route[j]] = [route[j], route[i]];
  return { elf, short: `Swap ${route[j].name} and ${route[i].name}`, say: `Take our closest one and swap ${route[j].name} with ${route[i].name}?`, route };
}

// ---------- Flying a route on the map ----------
const wrapDelta = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;

/**
 * Animates a simulated flight on one steady clock: every hour of the night takes `msPerHour`, flying
 * or waiting, in every flight. `speed()` (if given) multiplies that, read each frame, so the viewer can
 * speed the whole clock up without it jumping. `view` draws: sleigh(lat, lng, east), night(ms), arrive(leg, i),
 * trail(points), and optionally wait(leg, i) when he settles in to wait for a city's night.
 * Resolves true when done, false if `token.live` went false part way.
 */
export function fly(sim, view, token, { msPerHour = 1200, speed = () => 1 } = {}) {
  const tEnd = sim.end;
  return new Promise((resolve) => {
    let last = null;
    let t = sim.start;
    let i = 0; // the leg in progress
    let waiting = false;
    const trail = [];
    function step(now) {
      if (!token.live) { resolve(false); return; }
      // Advance by the time since the last frame (capped, so a background tab doesn't leap ahead).
      if (last !== null) t = Math.min(tEnd, t + (Math.min(100, now - last) / msPerHour) * speed() * HOUR);
      last = now;
      view.night(t);
      // Settle every leg the clock has passed.
      while (i < sim.legs.length && t >= sim.legs[i].deliver) {
        const leg = sim.legs[i];
        if (trail.at(-1) !== leg.city) { trail.push(leg.city); view.trail(trail); }
        view.sleigh(leg.city.lat, leg.city.lng, wrapDelta(leg.from.lng, leg.city.lng) > 0);
        view.arrive(leg, i);
        i++;
        waiting = false;
      }
      const leg = sim.legs[i];
      if (!leg) { resolve(true); return; }
      if (t < leg.arrive) {
        const f = Math.max(0, (t - leg.depart) / (leg.arrive - leg.depart || 1));
        view.sleigh(leg.from.lat + (leg.city.lat - leg.from.lat) * f, leg.from.lng + wrapDelta(leg.from.lng, leg.city.lng) * f, wrapDelta(leg.from.lng, leg.city.lng) > 0);
      } else if (!waiting) {
        // Landed early: he waits here for the city's night.
        waiting = true;
        trail.push(leg.city);
        view.trail(trail);
        view.sleigh(leg.city.lat, leg.city.lng, wrapDelta(leg.from.lng, leg.city.lng) > 0);
        view.wait?.(leg, i);
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}
