import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDonationUrl, parseDetails, FieldError } from '../server/fields.js';
import { safeUrl } from '../public/js/md.js';

const DETAILS = {
  relationship: 'owner', street: '12 Peel Street', suburb: 'Tamworth', state: 'NSW', displayType: 'footpath',
};

test('a donation link is kept as a full web address', () => {
  assert.equal(parseDonationUrl('https://www.redcross.org.au/donate'), 'https://www.redcross.org.au/donate');
  assert.equal(parseDonationUrl('  www.example.org/give  '), 'https://www.example.org/give', 'https:// added');
  assert.equal(parseDonationUrl('example.org/give?ref=lights'), 'https://example.org/give?ref=lights');
  assert.equal(parseDonationUrl(''), null);
});

test('anything that is not a web page is refused', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'mailto:me@example.org', 'not a link', 'https://user:pass@example.org', 'localhost']) {
    assert.throws(() => parseDonationUrl(bad), (err) => err instanceof FieldError && err.field === 'donationUrl', bad);
  }
});

test('the link only stays while the display collects for charity', () => {
  const withCharity = parseDetails({ ...DETAILS, features: '["charity"]', donationUrl: 'example.org/give' });
  assert.equal(withCharity.donation_url, 'https://example.org/give');
  const without = parseDetails({ ...DETAILS, features: '["music"]', donationUrl: 'example.org/give' });
  assert.equal(without.donation_url, null);
  assert.throws(() => parseDetails({ ...DETAILS, features: '["charity"]', donationUrl: 'javascript:alert(1)' }), FieldError);
});

test('formatted text only links to web pages', () => {
  assert.equal(safeUrl('https://example.org/a'), 'https://example.org/a');
  assert.equal(safeUrl('www.example.org'), 'https://www.example.org/');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:text/html,hi'), null);
});
