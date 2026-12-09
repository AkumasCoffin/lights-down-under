// Where photo files live: the local data/uploads folder, or a Cloudflare R2 bucket.
// R2 is used when R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET are all set;
// files are then served from MEDIA_URL (the bucket's custom domain), not from this server.
import fs from 'node:fs/promises';
import path from 'node:path';
import { AwsClient } from 'aws4fetch';
import { config, uploadsDir } from './config.js';

const CACHE = 'public, max-age=31536000, immutable';

const local = {
  name: 'local',
  async put(key, body) {
    await fs.mkdir(uploadsDir, { recursive: true });
    await fs.writeFile(path.join(uploadsDir, key), body);
  },
  async remove(key) {
    await fs.rm(path.join(uploadsDir, key), { force: true });
  },
  async exists(key) {
    try { await fs.access(path.join(uploadsDir, key)); return true; } catch { return false; }
  },
  async get(key) {
    try { return await fs.readFile(path.join(uploadsDir, key)); } catch { return null; }
  },
  url: (key) => `/uploads/${key}`,
};

function r2Store({ accountId, accessKeyId, secretAccessKey, bucket, mediaUrl }) {
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
  const endpoint = `https://${accountId}.r2.cloudflarestorage.com/${encodeURIComponent(bucket)}`;
  const objectUrl = (key) => `${endpoint}/${key.split('/').map(encodeURIComponent).join('/')}`;

  async function send(method, key, init = {}) {
    for (let attempt = 1; ; attempt++) {
      let res;
      try {
        res = await client.fetch(objectUrl(key), { method, ...init });
      } catch (err) {
        if (attempt < 3) { await new Promise((r) => setTimeout(r, 300 * attempt)); continue; }
        throw new Error(`R2 ${method} ${key} failed: ${err.message}`);
      }
      if (res.status >= 500 && attempt < 3) { await new Promise((r) => setTimeout(r, 300 * attempt)); continue; }
      return res;
    }
  }

  return {
    name: 'r2',
    async put(key, body, contentType) {
      const res = await send('PUT', key, {
        body,
        headers: { 'content-type': contentType, 'cache-control': CACHE },
      });
      if (!res.ok) throw new Error(`R2 upload of ${key} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
    },
    async remove(key) {
      const res = await send('DELETE', key);
      if (!res.ok && res.status !== 404) throw new Error(`R2 delete of ${key} failed: ${res.status}`);
    },
    async exists(key) {
      const res = await send('HEAD', key);
      return res.ok;
    },
    async get(key) {
      const res = await send('GET', key);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`R2 download of ${key} failed: ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    },
    url: (key) => `${mediaUrl}/${key}`,
  };
}

const r2 = config.r2;
export const storage = r2.accountId && r2.accessKeyId && r2.secretAccessKey && r2.bucket
  ? r2Store(r2)
  : local;
export { local as localStorage };
