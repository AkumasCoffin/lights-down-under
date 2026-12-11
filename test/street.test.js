import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STREETS, STYLES, SPOTS, ITEMS, REQUESTS, FULL, scoreHouse, bestPossible, starsFor, emptyHouse, trayLeft, keyOf, powerOf,
} from '../public/js/street-rules.js';

const house = (style, decor) => ({ ...emptyHouse(style), ...decor });

test('going over a house’s fuse blows it: no points', () => {
  const decor = house('brick', { yardL: { item: 'santa' }, yardR: { item: 'santa' }, roof: { item: 'net' } });
  assert.equal(powerOf(decor), 12);
  const r = scoreHouse(decor, 'kids', 11);
  assert.equal(r.blown, true);
  assert.equal(r.score, 0);
});

test('the judges score how lit up it is, the owner’s request and variety', () => {
  const blue = house('twostorey', {
    roofline: { item: 'string', colour: 'blue' }, windows: { item: 'string', colour: 'blue' },
    fence: { item: 'string', colour: 'blue' }, yardL: { item: 'reindeer' }, yardR: { item: 'reindeer' },
  });
  const r = scoreHouse(blue, 'blueWhite', 20);
  assert.equal(r.met, true); // blue lights and warm-white reindeer fit "blue and white"
  assert.equal(r.score, Math.round((5 / FULL) * 50) + 40); // five things up, request met, only two kinds
  const withStar = scoreHouse({ ...blue, peak: { item: 'star' } }, 'blueWhite', 20);
  assert.equal(withStar.met, false); // a gold star isn't blue or white
  assert.equal(REQUESTS.blueWhite.allows({ item: 'star' }), false);
  // More than six things don't light it up any more, but nine is what "go nuts" wants
  const nine = house('cottage', Object.fromEntries(['roofline', 'eaves', 'peak', 'windows', 'door', 'fence', 'path', 'letterbox', 'chimney']
    .map((s) => [s, { item: SPOTS[s].items[0], colour: 'warm' }])));
  assert.equal(scoreHouse(nine, 'big', 40).score, 100);
  assert.equal(scoreHouse({ ...nine, chimney: null }, 'big', 40).met, false);
});

test('the new requests', () => {
  const aussie = house('shack', { palm: { item: 'palm' }, driveway: { item: 'ute' } });
  assert.equal(REQUESTS.aussie.check(aussie), true);
  assert.equal(REQUESTS.aussie.check({ ...aussie, driveway: null }), false);
  assert.equal(REQUESTS.classy.allows({ item: 'snowman' }), false, 'a blow-up, even a white one');
  assert.equal(REQUESTS.traditional.check(house('cottage', { yardL: { item: 'tree' }, yardR: { item: 'nativity' }, door: { item: 'garland' } })), false, 'a wreath on the door, not garland');
  assert.equal(REQUESTS.traditional.check(house('cottage', { yardL: { item: 'tree' }, yardR: { item: 'nativity' }, door: { item: 'doorWreath' } })), true);
  assert.equal(REQUESTS.roofShow.check(house('brick', { roofline: { item: 'chase' }, eaves: { item: 'icicles' } })), false);
});

test('every street: the elves share out the tray properly, and their best is a fair target', () => {
  for (const street of STREETS) {
    for (const [, request, style] of street.houses) {
      assert.ok(REQUESTS[request], `${street.name}: ${request}`);
      assert.ok(STYLES[style], `${street.name}: ${style}`);
    }
    for (const key of Object.keys(street.tray)) assert.ok(ITEMS[key.split('.')[0]], `${street.name}: ${key}`);
    const { best, decor } = bestPossible(street);
    assert.ok(best >= 80 && best <= 100, `${street.name}: ${best}`);
    assert.equal(bestPossible(street).best, best, 'the same every time');
    // Nothing used that isn't in the tray, and everything where it can go
    for (const [k, n] of Object.entries(trayLeft(street, decor))) assert.ok(n >= 0, `${street.name}: too many ${k}`);
    decor.forEach((d, i) => {
      for (const [spot, it] of Object.entries(d)) {
        if (!it) continue;
        assert.ok(STYLES[street.houses[i][2]].spots.includes(spot), `${street.name}: no ${spot} on a ${street.houses[i][2]}`);
        assert.ok(SPOTS[spot].items.includes(it.item), `${street.name}: ${keyOf(it)} can't go on the ${spot}`);
      }
    });
    assert.equal(starsFor(best, best), 3);
    assert.equal(starsFor(0, best), 0);
  }
});
