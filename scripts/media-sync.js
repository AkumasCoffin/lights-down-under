// Copies photos from data/uploads into the R2 bucket. Safe to run again: files already
// in the bucket are skipped. Local files are left alone (delete them yourself once happy).
//   npm run media:sync
import fs from 'node:fs/promises';
import { uploadsDir } from '../server/config.js';
import { storage } from '../server/storage.js';

if (storage.name !== 'r2') {
  console.log('R2 isn’t configured (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET), nothing to do.');
  process.exit(0);
}

const MIME = { avif: 'image/avif', webp: 'image/webp' };
let files = [];
try {
  files = (await fs.readdir(uploadsDir)).filter((f) => /^[a-f0-9]{24}_\w+\.(avif|webp)$/.test(f));
} catch {
  // no local uploads folder
}

let uploaded = 0;
let skipped = 0;
const queue = [...files];
async function worker() {
  for (let f = queue.shift(); f; f = queue.shift()) {
    if (await storage.exists(f)) { skipped++; continue; }
    await storage.put(f, await fs.readFile(`${uploadsDir}/${f}`), MIME[f.split('.').pop()]);
    uploaded++;
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
console.log(`R2: uploaded ${uploaded}, already there ${skipped}, of ${files.length} local photo files.`);
