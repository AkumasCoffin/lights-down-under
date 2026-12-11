import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES, simulate, bestRoute, score, pickCities, PLAN_CITIES, nextIdea, judge, better } from '../public/js/santa-flight.js';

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

test('the elves start out wrong, only ever get closer, and find a working route by tweaking', () => {
  let found = 0;
  const tries = [];
  for (let run = 0; run < 20; run++) {
    const state = { attempt: 0, failed: 0, best: null };
    let firstWorking = null;
    for (let n = 0; n < 1500 && firstWorking === null; n++) {
      const idea = nextIdea(state);
      assert.equal(idea.route.length, PLAN_CITIES.length);
      assert.equal(new Set(idea.route.map((c) => c.id)).size, PLAN_CITIES.length);
      assert.ok(idea.elf && idea.say && idea.short);
      state.attempt++;
      const result = judge(simulate(idea.route, YEAR));
      if (n < 3) assert.ok(result.firstLate >= 0, `first ideas should fail: ${idea.short}`);
      if (better(result, state.best)) {
        if (state.best) assert.ok(result.reached >= state.best.reached);
        state.best = { ids: idea.route.map((c) => c.id), ...result };
      }
      if (state.best.firstLate === -1) firstWorking = n + 1;
    }
    if (firstWorking !== null) { found++; tries.push(firstWorking); }
  }
  assert.ok(found === 20, `found a working route in ${found} of 20 runs`);
  const median = tries.sort((a, b) => a - b)[Math.floor(tries.length / 2)];
  assert.ok(median > 15, `too easy: median ${median} tries`);
  console.log(`# working route after ${median} tries (median), range ${tries[0]}-${tries.at(-1)}`);
});
