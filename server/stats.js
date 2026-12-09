// Owner stats: how many people opened a display, and how many came from its yard sign's QR code.
// Counted once per connection per display per day; only daily totals are stored.
import { db } from './db.js';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });

let seenDay = '';
const seen = new Set();
const bump = db.prepare(`
  INSERT INTO display_stats (display_id, day, views, scans) VALUES (?, ?, 1, ?)
  ON CONFLICT (display_id, day) DO UPDATE SET views = views + 1, scans = scans + excluded.scans
`);
const bumpScan = db.prepare('UPDATE display_stats SET scans = scans + 1 WHERE display_id = ? AND day = ?');

/** Records that someone opened a display. fromSign = they scanned the yard sign. */
export function countView(displayId, ipHash, fromSign = false) {
  const day = today();
  if (day !== seenDay || seen.size > 200_000) {
    seen.clear();
    seenDay = day;
  }
  const viewKey = `${displayId}:${ipHash}`;
  if (!seen.has(viewKey)) {
    seen.add(viewKey);
    bump.run(displayId, day, fromSign ? 1 : 0);
    if (fromSign) seen.add(`${viewKey}:sign`);
    return;
  }
  if (fromSign && !seen.has(`${viewKey}:sign`)) {
    seen.add(`${viewKey}:sign`);
    bumpScan.run(displayId, day);
  }
}

/** For the owner's edit page: this week (last 7 days) and since it was added. */
export function ownerStats(row) {
  const weekStartDay = daysAgo(6);
  const weekStart = Date.now() - 7 * 86400000;
  const sum = (since) => db.prepare(`
    SELECT COALESCE(SUM(views), 0) AS views, COALESCE(SUM(scans), 0) AS scans FROM display_stats WHERE display_id = ? AND day >= ?
  `).get(row.id, since);
  const count = (table, since) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE display_id = ? AND season = ? AND created_at >= ?`)
    .get(row.id, row.season, since).n;
  const rating = db.prepare('SELECT COUNT(*) AS n, AVG(stars) AS avg FROM ratings WHERE display_id = ? AND season = ?').get(row.id, row.season);
  const week = sum(weekStartDay);
  const all = sum('0000-00-00');
  return {
    week: { views: week.views, scans: week.scans, visits: count('visits', weekStart), ratings: count('ratings', weekStart) },
    season: { views: all.views, scans: all.scans, visits: count('visits', 0), ratings: rating.n },
    rating: rating.n ? { avg: Math.round(rating.avg * 10) / 10, count: rating.n } : null,
  };
}
