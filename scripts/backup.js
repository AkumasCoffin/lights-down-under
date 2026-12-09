// Writes a consistent copy of the database to data/backups/ (safe while the server runs).
// Photos live in data/uploads/ – back that folder up with your usual file backup (rsync, restic…).
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../server/db.js';
import { config } from '../server/config.js';

const dir = path.join(config.dataDir, 'backups');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `ldu-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
db.close();

// Keep the 14 most recent backups.
const backups = fs.readdirSync(dir).filter((f) => /^ldu-.*\.db$/.test(f)).sort();
for (const old of backups.slice(0, -14)) fs.rmSync(path.join(dir, old));
console.log(`Backup written to ${file}`);
