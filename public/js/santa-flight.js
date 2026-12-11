// Flights on the Santa Tracker map that aren't the real one: the elves' test flights in the
// practice run, and the routes visitors plan themselves.
//
// The rules: Santa flies at reindeer speed and visits each city on Christmas Eve night, between 10pm
// and 12:30am its time (when NORAD and Google have him coming). If he gets there before 10pm he waits;
// after 12:30am he's late.
import { christmasMidnight } from './santa-route.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
export const KMH = 15_000; // reindeer speed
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

/**
 * Fly a route (cities in visiting order) and see how it goes. `takeoff` is when he leaves the Pole:
 * the planner passes the real night's take-off; by default it's an hour before the first city's Christmas.
 */
export function simulate(route, year, takeoff) {
  const due = route.map((c) => christmasMidnight(c.tz, year));
  const start = takeoff ?? Math.min(...due) - HOUR;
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

// ---------- The elves' test flights (the practice run plays these before the real route) ----------
const TEST_CITIES = cities(['auckland', 'sydney', 'tokyo', 'beijing', 'bangkok', 'delhi', 'dubai', 'moscow', 'cairo', 'paris', 'london', 'rio', 'newyork', 'losangeles']);

export function testFlights(year) {
  const best = bestRoute(TEST_CITIES, year);
  return [
    {
      name: 'Alphabetical order',
      intro: 'Test flight 1: alphabetical order. Neat and tidy. What could go wrong?',
      route: [...TEST_CITIES].sort((a, b) => a.name.localeCompare(b.name)),
    },
    {
      name: 'West to east',
      intro: 'Test flight 2: let’s try going round the world the other way!',
      route: [...best].reverse(),
    },
    {
      name: 'Australia first',
      intro: 'Test flight 3: Australia first, obviously. The Aussie elves insisted.',
      // All of Australia, Perth included: waiting for Perth's night is what makes him miss Auckland.
      route: [...cities(['sydney', 'perth']), ...best.filter((c) => c.country !== 'Australia')],
    },
  ];
}

// ---------- Flying a route on the map ----------
const wrapDelta = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;

/**
 * Animates a simulated flight. `view` draws: sleigh(lat, lng, east), night(ms), arrive(leg, i), trail(points).
 * Resolves true when done, false if `token.live` went false part way.
 */
export function fly(sim, view, token, { legMs = 1000, holdMs = 450 } = {}) {
  return new Promise((resolve) => {
    let i = 0;
    let phase = 'fly';
    let began = performance.now();
    const trail = [];
    function step(now) {
      if (!token.live) { resolve(false); return; }
      const leg = sim.legs[i];
      if (!leg) { resolve(true); return; }
      if (phase === 'fly') {
        const f = Math.min(1, (now - began) / legMs);
        const e = f < 0.5 ? 2 * f * f : 1 - ((-2 * f + 2) ** 2) / 2; // ease in and out
        const lat = leg.from.lat + (leg.city.lat - leg.from.lat) * e;
        const lng = leg.from.lng + wrapDelta(leg.from.lng, leg.city.lng) * e;
        view.sleigh(lat, lng, wrapDelta(leg.from.lng, leg.city.lng) > 0);
        view.night(leg.depart + (leg.arrive - leg.depart) * f);
        if (f >= 1) {
          trail.push(leg.city);
          view.trail(trail);
          view.arrive(leg, i);
          phase = 'hold';
          began = now;
        }
      } else {
        const f = Math.min(1, (now - began) / holdMs);
        view.night(leg.arrive + (leg.deliver - leg.arrive) * f);
        if (f >= 1) {
          i++;
          phase = 'fly';
          began = now;
        }
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}
