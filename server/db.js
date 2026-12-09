import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

fs.mkdirSync(config.dataDir, { recursive: true });

export const db = new DatabaseSync(process.env.DB_PATH || path.join(config.dataDir, 'ldu.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

// Each entry runs once, in order. Append new migrations; never edit old ones.
const migrations = [
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('owner', 'moderator')),
    created_at    INTEGER NOT NULL,
    last_login_at INTEGER
  );

  CREATE TABLE sessions (
    id         TEXT PRIMARY KEY,           -- sha256 of the cookie token
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE displays (
    id             INTEGER PRIMARY KEY,
    title          TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    lat            REAL NOT NULL,
    lng            REAL NOT NULL,
    suburb         TEXT,
    state          TEXT,
    postcode       TEXT,
    photo          TEXT,                    -- file id in data/uploads
    photo_w        INTEGER,                 -- preview size, for layout without jumps
    photo_h        INTEGER,
    photo_lqip     TEXT,                    -- tiny blurred placeholder (data URI)
    status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    season         INTEGER NOT NULL,
    report_count   INTEGER NOT NULL DEFAULT 0,
    submitter_hash TEXT,
    created_at     INTEGER NOT NULL,
    reviewed_at    INTEGER,
    reviewed_by    INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX displays_status_season ON displays(status, season);

  CREATE TABLE reports (
    id            INTEGER PRIMARY KEY,
    display_id    INTEGER NOT NULL REFERENCES displays(id) ON DELETE CASCADE,
    reason        TEXT NOT NULL,
    note          TEXT NOT NULL DEFAULT '',
    reporter_hash TEXT NOT NULL,
    created_at    INTEGER NOT NULL,
    UNIQUE (display_id, reporter_hash)
  );

  CREATE TABLE geocode_cache (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  `,
];

const { user_version: version } = db.prepare('PRAGMA user_version').get();
for (let i = version; i < migrations.length; i++) {
  db.exec('BEGIN');
  try {
    db.exec(migrations[i]);
    db.exec(`PRAGMA user_version = ${i + 1}`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
