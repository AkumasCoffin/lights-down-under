// R2 storage driver, against a stubbed fetch (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, {
  R2_ACCOUNT_ID: 'acct123', R2_ACCESS_KEY_ID: 'AKIDEXAMPLE', R2_SECRET_ACCESS_KEY: 'secretexample',
  R2_BUCKET: 'ldu-media', MEDIA_URL: 'https://media.example/',
});
const calls = [];
globalThis.fetch = async (input, init) => {
  const req = input instanceof Request ? input : new Request(input, init);
  calls.push({ url: req.url, method: req.method, headers: Object.fromEntries(req.headers), body: req.body ? Buffer.from(await req.arrayBuffer()) : null });
  if (req.method === 'HEAD') return new Response(null, { status: req.url.endsWith('there.avif') ? 200 : 404 });
  return new Response(null, { status: req.method === 'DELETE' ? 204 : 200 });
};
const { storage } = await import('../server/storage.js');

test('uses R2 when configured and serves from MEDIA_URL', () => {
  assert.equal(storage.name, 'r2');
  assert.equal(storage.url('abc_sq.avif'), 'https://media.example/abc_sq.avif');
});

test('uploads are signed PUTs with type and long cache', async () => {
  await storage.put('abc_sq.avif', Buffer.from('img'), 'image/avif');
  const c = calls.at(-1);
  assert.equal(c.method, 'PUT');
  assert.equal(c.url, 'https://acct123.r2.cloudflarestorage.com/ldu-media/abc_sq.avif');
  assert.match(c.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/auto\/s3\/aws4_request/);
  assert.equal(c.headers['content-type'], 'image/avif');
  assert.equal(c.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(c.body.toString(), 'img');
});

test('exists and remove', async () => {
  assert.equal(await storage.exists('there.avif'), true);
  assert.equal(await storage.exists('missing.avif'), false);
  await storage.remove('abc_sq.avif');
  assert.equal(calls.at(-1).method, 'DELETE');
});
