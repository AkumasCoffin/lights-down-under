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
  // 2: richer display details from the submission form
  `
  ALTER TABLE displays ADD COLUMN relationship     TEXT;    -- 'owner' | 'visitor'
  ALTER TABLE displays ADD COLUMN street           TEXT;    -- '12 Smith Street'
  ALTER TABLE displays ADD COLUMN display_type     TEXT;    -- 'footpath' | 'walk_in' | 'light_show'
  ALTER TABLE displays ADD COLUMN features         TEXT NOT NULL DEFAULT '[]';  -- JSON array of feature keys
  ALTER TABLE displays ADD COLUMN radio_freq       TEXT;    -- '88.1'
  ALTER TABLE displays ADD COLUMN start_date       TEXT;    -- 'YYYY-MM-DD'
  ALTER TABLE displays ADD COLUMN end_date         TEXT;
  ALTER TABLE displays ADD COLUMN lights_on        TEXT;    -- 'HH:MM', local time at the display
  ALTER TABLE displays ADD COLUMN lights_off       TEXT;
  ALTER TABLE displays ADD COLUMN theme            TEXT;
  ALTER TABLE displays ADD COLUMN setup_time       TEXT;
  ALTER TABLE displays ADD COLUMN years_running    INTEGER;
  ALTER TABLE displays ADD COLUMN accessibility    TEXT;
  ALTER TABLE displays ADD COLUMN parking          TEXT;
  ALTER TABLE displays ADD COLUMN favourite_detail TEXT;
  `,
  // 3: star ratings. One per visitor (anonymous cookie) per display per season.
  `
  CREATE TABLE ratings (
    id         INTEGER PRIMARY KEY,
    display_id INTEGER NOT NULL REFERENCES displays(id) ON DELETE CASCADE,
    season     INTEGER NOT NULL,
    voter_hash TEXT NOT NULL,              -- HMAC of the visitor cookie
    ip_hash    TEXT NOT NULL,              -- HMAC of the IP, to cap ratings per connection
    stars      INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (display_id, season, voter_hash)
  );
  CREATE INDEX ratings_season ON ratings(season, display_id);
  CREATE INDEX ratings_ip ON ratings(display_id, season, ip_hash);
  `,
  // 4: "I've been" visits, and owner edit links
  `
  CREATE TABLE visits (
    id         INTEGER PRIMARY KEY,
    display_id INTEGER NOT NULL REFERENCES displays(id) ON DELETE CASCADE,
    season     INTEGER NOT NULL,
    voter_hash TEXT NOT NULL,
    ip_hash    TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (display_id, season, voter_hash)
  );
  CREATE INDEX visits_season ON visits(season, display_id);
  CREATE INDEX visits_ip ON visits(display_id, season, ip_hash);

  ALTER TABLE displays ADD COLUMN owner_email TEXT;      -- only for sending the edit link; never shown
  ALTER TABLE displays ADD COLUMN edit_nonce  TEXT;      -- edit link = HMAC(salt, id + nonce); change it to revoke
  ALTER TABLE displays ADD COLUMN edited_at   INTEGER;   -- set when an owner edits a live display, until a moderator checks it
  CREATE INDEX displays_owner_email ON displays(owner_email);
  `,
  // 5: owner stats (daily views and yard-sign scans) and light streets.
  `
  CREATE TABLE display_stats (
    display_id INTEGER NOT NULL REFERENCES displays(id) ON DELETE CASCADE,
    day        TEXT NOT NULL,               -- 'YYYY-MM-DD', Sydney time
    views      INTEGER NOT NULL DEFAULT 0,  -- detail panel opened (once per connection per day)
    scans      INTEGER NOT NULL DEFAULT 0,  -- opened from the QR code on the owner's yard sign
    PRIMARY KEY (display_id, day)
  );

  -- Streets where lots of houses are lit up. 'manual' ones are marked by a moderator without
  -- listing each house; 'auto' ones are found when several listed displays share a street.
  CREATE TABLE streets (
    id         INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL CHECK (kind IN ('manual', 'auto')),
    key        TEXT NOT NULL,               -- 'NSW|tamworth|marius street', for matching displays
    name       TEXT NOT NULL,
    suburb     TEXT NOT NULL,
    state      TEXT NOT NULL,
    note       TEXT NOT NULL DEFAULT '',
    lat        REAL NOT NULL,               -- where its label and directions go
    lng        REAL NOT NULL,
    lines      TEXT,                        -- JSON [[[lat, lng], ...], ...] from OpenStreetMap, if found
    season     INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE (season, key)
  );
  `,
  // 6: a donation link for displays that collect for charity
  `
  ALTER TABLE displays ADD COLUMN donation_url TEXT;   -- 'https://…', only kept with the 'charity' feature
  `,
  // 7: the games leaderboard. Players are a username and a code; see server/games.js.
  `
  CREATE TABLE game_players (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    code_hash  TEXT NOT NULL UNIQUE,         -- keyed hash of the player's code, never the code
    hidden     INTEGER NOT NULL DEFAULT 0,   -- moderators can take a name off the boards
    ip_hash    TEXT,
    created_at INTEGER NOT NULL,
    seen_at    INTEGER NOT NULL
  );

  CREATE TABLE game_scores (
    player_id  INTEGER NOT NULL REFERENCES game_players(id) ON DELETE CASCADE,
    game       TEXT NOT NULL CHECK (game IN ('street', 'dash', 'fire')),
    level      INTEGER NOT NULL,
    stars      INTEGER NOT NULL DEFAULT 0,
    score      INTEGER NOT NULL DEFAULT 0,
    time       REAL,                         -- seconds, for games that time a level
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (player_id, game, level)
  );
  CREATE INDEX game_scores_game ON game_scores(game);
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
