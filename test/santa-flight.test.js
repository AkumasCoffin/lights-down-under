import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES, simulate, bestRoute, score, testFlights, pickCities } from '../public/js/santa-flight.js';

const YEAR = 2026;

test('the elves’ route gets every city on time and scores 100, whatever the cities', () => {
  const all = bestRoute(CITIES, YEAR);
  const sim = simulate(all, YEAR);
  assert.equal(sim.onTime, CITIES.length, sim.legs.filter((l) => !l.onTime).map((l) => `${l.city.name} ${Math.round(l.late / 60000)}m late`).join(', '));
  assert.equal(score(sim, sim), 100);
  for (let i = 0; i < 200; i++) {
    const picked = pickCities(1 + (i % 16));
    const best = simulate(bestRoute(picked, YEAR), YEAR);
    assert.equal(best.onTime, picked.length);
    assert.equal(score(best, best), 100);
  }
});

test('a route in the wrong order is late and scores lower', () => {
  const best = simulate(bestRoute(CITIES, YEAR), YEAR);
  const backwards = simulate(bestRoute(CITIES, YEAR).reverse(), YEAR);
  assert.ok(backwards.onTime <= 2, `${backwards.onTime} on time`); // the first city or two: he waits there for its night
  assert.ok(score(backwards, best) < 30);
});

test('every elf test flight fails, but Australia-first only just', () => {
  const flights = testFlights(YEAR);
  assert.equal(flights.length, 3);
  const results = flights.map((f) => simulate(f.route, YEAR));
  for (const r of results) assert.ok(r.onTime < r.legs.length);
  assert.equal(results[2].legs.length - results[2].onTime, 1); // just Auckland
});
