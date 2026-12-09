// Marks a list of light streets in one go.
//   node scripts/add-streets.js scripts/streets/greystanes-2026.txt
// See that file for the format. Streets already marked are skipped, so it's safe to run again.
import fs from 'node:fs';
import { addStreet, StreetError } from '../server/streets.js';
import { currentSeason } from '../server/config.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/add-streets.js <list.txt>');
  process.exit(1);
}

let state = 'NSW';
let suburbs = [];
const streets = [];
for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const setting = /^(state|suburbs):\s*(.+)$/i.exec(line);
  if (setting) {
    if (setting[1].toLowerCase() === 'state') state = setting[2].trim().toUpperCase();
    else suburbs = setting[2].split(',').map((s) => s.trim()).filter(Boolean);
    continue;
  }
  const [namePart, note = ''] = line.split('|').map((s) => s.trim());
  const pinned = /^(.*?)\s*\[(.+)\]$/.exec(namePart);
  streets.push({ name: pinned ? pinned[1] : namePart, suburbs: pinned ? [pinned[2].trim()] : suburbs, note });
}

const total = streets.length;
console.log(`Marking ${total} light streets for Christmas ${currentSeason()}…`);
const missed = [];
for (let i = 0; i < streets.length; i++) {
  const s = streets[i];
  let done = false;
  for (const suburb of s.suburbs) {
    try {
      const added = await addStreet({ name: s.name, suburb, state, note: s.note }, null);
      console.log(`  added    ${added.name}, ${added.suburb}${added.lines.length ? '' : ' (point only, no street shape)'}`);
      done = true;
      break;
    } catch (err) {
      if (!(err instanceof StreetError)) throw err;
      if (/already a light street/.test(err.message)) {
        console.log(`  skipped  ${s.name}: ${err.message}`);
        done = true;
        break;
      }
      if (/isn’t responding/.test(err.message)) {
        if (!s.retried) {
          s.retried = true;
          await new Promise((r) => setTimeout(r, 5000));
          s.suburbs = s.suburbs.slice(s.suburbs.indexOf(suburb));
          streets.push(s);
          console.log(`  waiting  ${s.name}: lookup timed out, will try again at the end`);
        } else {
          console.log(`  failed   ${s.name}: ${err.message}`);
        }
        done = true;
        break;
      }
      // Not in this suburb; try the next one.
    }
  }
  if (!done) missed.push(s.name);
}
if (missed.length) console.log(`\nCouldn’t find: ${missed.join(', ')}. Add them from moderation with the right suburb.`);
