import test from 'node:test';
import assert from 'node:assert/strict';
import { buildJourney, santaAt, christmasMidnight, nightPolygon, subsolarPoint } from '../public/js/santa-route.js';

test('Santa starts in Kiribati, ends in American Samoa, and reaches each place at local midnight', () => {
  const j = buildJourney(2026, [{ id: 1, title: 'Peel Street Sparkle', suburb: 'Tamworth', state: 'NSW', lat: -31.09, lng: 150.93 }]);
  assert.equal(j.stops[0].name, 'Kiritimati');
  assert.equal(j.stops.at(-1).name, 'Pago Pago');
  for (let i = 1; i < j.stops.length; i++) assert.ok(j.stops[i].at >= j.stops[i - 1].at, 'in time order');
  // Sydney is UTC+11 in December, so Christmas starts there at 13:00 UTC on the 24th.
  assert.equal(christmasMidnight('Australia/Sydney', 2026), Date.UTC(2026, 11, 24, 13));
  const sydney = j.stops.find((s) => s.name === 'Sydney');
  assert.ok(sydney.at >= Date.UTC(2026, 11, 24, 13) && sydney.at < Date.UTC(2026, 11, 24, 13, 30));
  assert.ok(j.stops.some((s) => s.displayId === 1), 'visits the displays');
  for (let i = 1; i < j.stops.length; i++) assert.ok(Math.abs(j.stops[i].lng - j.stops[i - 1].lng) <= 180, 'no jumps across the map');
});

test('Santa is home before and after, and somewhere sensible in between', () => {
  const j = buildJourney(2026);
  assert.equal(santaAt(j, Date.UTC(2026, 11, 20)).phase, 'before');
  assert.equal(santaAt(j, Date.UTC(2026, 11, 26)).phase, 'after');
  const mid = santaAt(j, Date.UTC(2026, 11, 24, 23)); // midnight in central Europe
  assert.equal(mid.phase, 'flying');
  assert.ok(mid.lat > 20 && mid.lat < 70, `over Europe or Africa: ${mid.lat}`);
});

test('the sun is over the southern tropic at Christmas', () => {
  const sun = subsolarPoint(Date.UTC(2026, 11, 24, 12));
  assert.ok(Math.abs(sun.lat + 23.4) < 0.3, `lat ${sun.lat}`);
  assert.ok(Math.abs(sun.lng) < 3, `lng ${sun.lng}`);
  const poly = nightPolygon(Date.UTC(2026, 11, 24, 12));
  assert.equal(poly[0][0], 90, 'the north is dark');
});
