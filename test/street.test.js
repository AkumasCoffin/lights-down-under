import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STREETS, REQUESTS, SLOT_IDS, scoreHouse, bestPossible, starsFor, costOf } from '../public/js/street-rules.js';

const empty = () => Object.fromEntries(SLOT_IDS.map((s) => [s, null]));

test('going over a house’s fuse blows it: no points', () => {
  const decor = { ...empty(), yardL: { item: 'santa' }, yardR: { item: 'santa' }, roof: { item: 'icicles' } };
  const r = scoreHouse(decor, 'kids', 10);
  assert.equal(r.blown, true);
  assert.equal(r.score, 0);
});

test('the judges score coverage, the owner’s request and variety', () => {
  const full = {
    roof: { item: 'string', colour: 'blue' }, peak: null, windows: { item: 'string', colour: 'blue' },
    fence: { item: 'string', colour: 'blue' }, yardL: { item: 'reindeer' }, yardR: { item: 'reindeer' },
  };
  const r = scoreHouse(full, 'blueWhite', 14);
  assert.equal(r.met, true); // blue lights and warm-white reindeer fit "blue and white"
  assert.equal(r.score, 42 + 40); // 5 of 6 spots, request met, only two kinds of decoration
  const withStar = scoreHouse({ ...full, peak: { item: 'star' } }, 'blueWhite', 14);
  assert.equal(withStar.met, false); // a gold star isn't blue or white
  assert.equal(REQUESTS.blueWhite.allows({ item: 'star' }), false);
});

test('every street can be finished, and the best possible fits its budget', () => {
  for (const street of STREETS) {
    const best = bestPossible(street);
    assert.ok(best >= 60 && best <= 100, `${street.name}: ${best}`);
    assert.equal(starsFor(best, best), 3);
    assert.equal(starsFor(0, best), 0);
  }
  assert.equal(costOf(empty()), 0);
});
