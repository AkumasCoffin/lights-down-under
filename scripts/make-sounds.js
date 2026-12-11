// Turns the chosen sounds (scripts/sounds.json) into small mono MP3s in public/sounds/<game>/.
// Needs ffmpeg. Run: node scripts/make-sounds.js "C:/path/to/unzipped/packs"
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { root } from '../server/config.js';

const packs = process.argv[2];
if (!packs || !fs.existsSync(packs)) {
  console.error('Give the folder the Kenney packs are unzipped into (one folder per pack).');
  process.exit(1);
}
const list = JSON.parse(fs.readFileSync(path.join(root, 'scripts/sounds.json'), 'utf8'));
let total = 0;
for (const [game, sounds] of Object.entries(list)) {
  if (game.startsWith('_')) continue;
  const dir = path.join(root, 'public/sounds', game);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, pick] of Object.entries(sounds)) {
    const { from, length } = typeof pick === 'string' ? { from: pick } : pick;
    // A long recording: keep the start, fading out over the last second and a half
    const cut = length ? `,atrim=0:${length},afade=t=out:st=${length - 1.5}:d=1.5` : '';
    const out = path.join(dir, `${name}.mp3`);
    const src = path.join(packs, from);
    // Trim the silence off the front and bring its loudest moment to -3 dB (the game sets how loud
    // each one plays), then mono, 64 kbps.
    const trim = `aformat=channel_layouts=mono,aresample=44100,silenceremove=start_periods=1:start_threshold=-50dB${cut}`;
    const probe = spawnSync('ffmpeg', ['-v', 'info', '-i', src, '-af', `${trim},volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const peak = Number((probe.match(/max_volume: (-?[\d.]+) dB/) || [])[1] ?? 0);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-af', `${trim},volume=${(-3 - peak).toFixed(1)}dB`,
      '-ac', '1', '-ar', '44100', '-b:a', '64k', out]);
    total += fs.statSync(out).size;
    console.log(`${game}/${name}.mp3  <- ${from}`);
  }
}
console.log(`${(total / 1024).toFixed(0)} KB in all`);
