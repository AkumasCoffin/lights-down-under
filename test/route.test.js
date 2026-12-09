import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestOrder, tripKm, googleMapsUrl, parseTrail, km } from '../public/js/route.js';

// Points along a line, given shuffled: the best order walks them end to end.
const line = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ lat: -31.09, lng: 150.90 + i * 0.01, i }));
const shuffled = [line[4], line[0], line[9], line[2], line[7], line[5], line[1], line[8], line[3], line[6]];

test('best order visits stops on a line end to end', () => {
  const order = bestOrder(shuffled).map((k) => shuffled[k].i);
  assert.ok(order.join() === '0,1,2,3,4,5,6,7,8,9' || order.join() === '9,8,7,6,5,4,3,2,1,0', order.join());
});

test('a start point decides which end the trip begins at', () => {
  const start = { lat: -31.09, lng: 151.2 }; // east of stop 9
  const order = bestOrder(shuffled, start).map((k) => shuffled[k].i);
  assert.equal(order.join(), '9,8,7,6,5,4,3,2,1,0');
  const ordered = order.map((i) => line[i]);
  assert.ok(Math.abs(tripKm(ordered, start) - km(start, line[0])) < 0.01);
});

test('best order beats the order things were picked in', () => {
  const pts = [{ lat: -33.8, lng: 151.0 }, { lat: -33.9, lng: 151.2 }, { lat: -33.81, lng: 151.01 }, { lat: -33.91, lng: 151.21 }];
  const best = bestOrder(pts).map((k) => pts[k]);
  assert.ok(tripKm(best) < tripKm(pts));
});

test('Google Maps link goes through every stop in order', () => {
  const url = new URL(googleMapsUrl(line.slice(0, 3)));
  assert.equal(url.searchParams.get('destination'), '-31.090000,150.920000');
  assert.equal(url.searchParams.get('waypoints'), '-31.090000,150.900000|-31.090000,150.910000');
  assert.equal(url.searchParams.get('origin'), null);
});

test('trail links only keep valid, unique stops, at most 10', () => {
  assert.deepEqual(parseTrail('d1.s2.d1.x9.d3'), ['d1', 's2', 'd3']);
  assert.equal(parseTrail(Array.from({ length: 15 }, (_, i) => `d${i + 1}`).join('.')).length, 10);
});
