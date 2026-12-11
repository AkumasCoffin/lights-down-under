// Renders the link-preview images in public/assets: og.png for the site, and one each for the
// games page, the three games, the leaderboard and the Santa Tracker. Run: npm run og
// The games' pictures are the card art from public/games/index.html, so they stay in step with it.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { root } from '../server/config.js';
import { elfWave, sleigh, workshop, penguin } from '../public/js/santa-art.js';

const W = 1200, H = 630;
const out = (name) => path.join(root, 'public/assets', name);
const SANS = 'Helvetica, Arial, sans-serif';
const NARROW = 'Arial Narrow, Roboto Condensed, Helvetica, Arial, sans-serif';

// ---------- The string of lights across the top ----------
function festoon({ swags = 6, sag = 70, top = 40 } = {}) {
  const colors = ['#ff5a5f', '#ffb547', '#4cd08a', '#5ab8ff', '#ff7bd5'];
  let wire = '', bulbs = '', n = 0;
  const span = W / swags;
  for (let i = 0; i < swags; i++) {
    const x0 = i * span, x1 = x0 + span, cx = x0 + span / 2;
    wire += `<path d="M${x0} ${top} Q ${cx} ${top + sag * 2} ${x1} ${top}" fill="none" stroke="#2c4a37" stroke-width="4"/>`;
    for (const t of [0.2, 0.5, 0.8]) {
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t ** 2 * x1;
      const y = top + 2 * (1 - t) * t * sag * 2;
      const c = colors[n++ % colors.length];
      bulbs += `<g transform="translate(${x} ${y})">
        <circle cx="0" cy="34" r="34" fill="${c}" opacity="0.35" filter="url(#blur)"/>
        <rect x="-8" y="0" width="16" height="13" rx="3" fill="#3a5243"/>
        <path d="M0 10 C 16 16 20 36 0 58 C -20 36 -16 16 0 10 Z" fill="${c}"/>
      </g>`;
    }
  }
  return wire + bulbs;
}

// The card art's classes, with the site's colours written out (the renderer has no CSS variables).
const STYLE = `<style>
  .gc-ground { fill: #1d3a2a; } .gc-wall { fill: #3a4a63; } .gc-wall--b { fill: #4a3a55; }
  .gc-roof { fill: #23324a; } .gc-roof--b { fill: #2e2440; } .gc-window { fill: #ffd27a; opacity: 0.85; }
  .gc-door { fill: #1a1410; } .gc-iron { fill: #8a96a6; } .gc-star { fill: #ffcf5a; }
  .b1 { fill: #ff4d57; } .b2 { fill: #ffb547; } .b3 { fill: #3fd46a; } .b4 { fill: #5fb8ff; }
  .elf-leg { fill: #e23c45; } .elf-stripe { stroke: #fff; stroke-width: 1.3; } .elf-shoe { fill: #4a2c17; }
  .elf-coat { fill: #2fa84f; } .elf-belt { fill: #3a2414; } .elf-buckle { fill: none; stroke: #ffcf5a; stroke-width: 1.3; }
  .elf-collar { fill: #e23c45; } .elf-arm { fill: none; stroke: #2fa84f; stroke-width: 4.5; stroke-linecap: round; }
  .elf-hand, .elf-ear, .elf-face { fill: #f6d2b5; } .elf-cheek { fill: #f29a9a; } .elf-eye { fill: #1d140c; }
  .elf-smile { fill: none; stroke: #8a3a2a; stroke-width: 1.4; stroke-linecap: round; }
  .elf-hat { fill: #2fa84f; } .elf-hat-band { fill: #e23c45; } .elf-bell { fill: #ffcf5a; }
  .rein { fill: none; stroke: #ffcf5a; stroke-width: 1; } .deer-body { fill: #a26d3f; } .deer-eye { fill: #1a0f08; }
  .deer-antler { fill: none; stroke: #e9cfa4; stroke-width: 1.5; stroke-linecap: round; }
  .deer-legs path { fill: none; stroke: #8a5a31; stroke-width: 2.4; stroke-linecap: round; } .rudolph { fill: #ff2b2b; }
  .sleigh-body { fill: #e23c45; stroke: #ffcf5a; stroke-width: 1.4; } .sleigh-trim { stroke: #ffcf5a; stroke-width: 1.2; }
  .runner { fill: none; stroke: #ffcf5a; stroke-width: 2.2; stroke-linecap: round; } .sack { fill: #8a5a31; }
  .santa-face { fill: #f6d6bb; } .santa-beard, .santa-pom { fill: #fff; } .santa-hat { fill: #e23c45; }
  .santa-arm { stroke: #e23c45; stroke-width: 4; stroke-linecap: round; }
  .ws-snow-ground, .ws-roof-snow { fill: #f4f8ff; } .ws-wall { fill: #8a4b2a; } .ws-roof { fill: #b3242c; }
  .ws-door { fill: #3b1f10; } .ws-window { fill: #ffd56b; } .ws-chimney { fill: #6b3a22; } .ws-smoke { fill: rgba(240, 244, 255, 0.7); }
  .pole-white { stroke: #fff; stroke-width: 4; } .pole-red { stroke: #e23c45; stroke-width: 4; stroke-dasharray: 4 4; } .pole-ball { fill: #ffcf5a; }
  .pg-body, .pg-wing { fill: #1b2430; } .pg-belly { fill: #f4f7fb; } .pg-eye { fill: #0b0f14; } .pg-beak, .pg-foot { fill: #ff9f1c; }
  .pg-scarf { fill: #2fa84f; } .hat-red { fill: #e23c45; } .hat-white { fill: #fff; }
</style>`;

// ---------- The games' card art ----------
const hub = fs.readFileSync(path.join(root, 'public/games/index.html'), 'utf8');
const arts = [...hub.matchAll(/<svg viewBox="0 0 240 130">([\s\S]*?)<\/svg>/g)].map((m) => m[1].replace(/<!--[\s\S]*?-->/g, ''));
if (arts.length !== 3) throw new Error(`Expected 3 game cards in the games page, found ${arts.length}`);
const ART = { street: arts[0], dash: arts[1], fire: arts[2] };
/** One of the Santa Tracker's drawings, placed at x, y and `w` wide. */
const place = (art, x, y, w) => {
  const [, vw, vh] = art.match(/viewBox="0 0 (\d+) (\d+)"/);
  return art.replace(/<svg viewBox="[^"]*" aria-hidden="true"( class="[^"]*")?>/, `<svg x="${x}" y="${y}" width="${w}" height="${(w * vh) / vw}" viewBox="0 0 ${vw} ${vh}">`);
};
// The Santa Tracker: night over the North Pole, the sleigh heading off with its trail behind it.
const stars = [[20, 18], [62, 40], [104, 12], [150, 30], [186, 10], [212, 44], [36, 62], [128, 52], [228, 20], [90, 70]]
  .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 0.9 : 1.4}" fill="#fff4dd" opacity="${i % 2 ? 0.6 : 0.95}"/>`).join('');
ART.santa = `<rect width="240" height="130" fill="#0b1a2a"/>${stars}
  <circle cx="52" cy="30" r="13" fill="#fff1c4"/><circle cx="58" cy="26" r="12" fill="#0b1a2a"/>
  <path d="M70 70 Q96 56 122 50" fill="none" stroke="#ffcf5a" stroke-width="1.6" stroke-dasharray="3 4" stroke-linecap="round" opacity="0.8"/>
  <path d="M0 112 Q60 100 120 108 T240 104V130H0z" fill="#f4f8ff"/>
  ${place(workshop, 12, 64, 84)}${place(penguin, 108, 92, 18)}${place(penguin, 126, 95, 15)}
  ${place(sleigh, 120, 24, 100)}`;
// Dash's elf sits on top of its card as HTML; here it's drawn into the picture.
const elf = (x, y, w) => elfWave.replace('<svg viewBox="0 0 44 64" aria-hidden="true">', `<svg x="${x}" y="${y}" width="${w}" height="${(w * 64) / 44}" viewBox="0 0 44 64">`);
ART.dash += elf(48, 46, 30);

/** A game's picture in a candy-cane frame, `w` wide, at x, y. Ids are made unique per picture. */
function framed(game, x, y, w, k) {
  const h = (w * 130) / 240;
  const art = ART[game].replace(/id="(\w+)"/g, `id="$1${k}"`).replace(/url\(#(\w+)\)/g, `url(#$1${k})`);
  return `<g transform="translate(${x} ${y})">
    <rect x="-14" y="-14" width="${w + 28}" height="${h + 28}" rx="26" fill="url(#cane)"/>
    <rect x="-6" y="-6" width="${w + 12}" height="${h + 12}" rx="18" fill="#fff8ea"/>
    <clipPath id="clip${k}"><rect width="${w}" height="${h}" rx="12"/></clipPath>
    <g clip-path="url(#clip${k})"><rect width="${w}" height="${h}" fill="#10233b"/><svg width="${w}" height="${h}" viewBox="0 0 240 130">${art}</svg></g>
  </g>`;
}

const defs = `<defs>
  <filter id="blur" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="12"/></filter>
  <pattern id="cane" width="28" height="28" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <rect width="28" height="28" fill="#fff8ea"/><rect width="14" height="28" fill="#e23c45"/>
  </pattern>
</defs>`;
const page = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${defs}${STYLE}
  <rect width="${W}" height="${H}" fill="#0f2230"/>${festoon()}${body}</svg>`;
const lines = (x, y, size, gap, text, attrs) => text.map((t, i) => `<text x="${x}" y="${y + i * gap}" ${attrs} font-size="${size}">${t}</text>`).join('');
const title = (x, y, text, size = 84) => lines(x, y, size, size * 0.98, text, `font-family="${NARROW}" font-weight="800" fill="#fff4dd" letter-spacing="-2"`);
const sub = (x, y, text, size = 32) => lines(x, y, size, size * 1.3, text, `font-family="${SANS}" fill="#b9c7bf"`);
const site = (x, y, text = 'Free to play at ldu.forcequit.xyz') => `<text x="${x}" y="${y}" font-family="${SANS}" font-weight="700" font-size="26" fill="#ffcf5a">${text}</text>`;

// ---------- One per game: the picture on the right, the name on the left ----------
function gameImage(game, name, blurb, size = 84) {
  const top = name.length > 2 ? 250 : 300;
  return page(`${title(70, top, name, size)}${sub(72, top + (name.length - 1) * size * 0.98 + 82, blurb)}${site(72, 572)}${framed(game, 640, 236, 500, game)}`);
}

const images = {
  'og.png': page(`<text x="80" y="420" font-family="${NARROW}" font-weight="800" font-size="104" fill="#fff4dd" letter-spacing="-2">Lights Down Under</text>
    <text x="84" y="490" font-family="${SANS}" font-size="38" fill="#b9c7bf">Christmas light displays across Australia</text>`),
  'og-street.png': gameImage('street', ['Light Up', 'the Street'], ['Decorate every house before', 'the judges drive past.']),
  'og-dash.png': gameImage('dash', ['Summer', 'Christmas', 'Dash'], ['Run across hot rooftops and', 'find Santa’s goon bags.'], 72),
  'og-fire.png': gameImage('fire', ['Santa’s Fire', 'Truck Run'], ['Throw lollies to the kids', 'lining the street.']),
  'og-santa.png': page(`${title(70, 300, ['Santa', 'Tracker'], 96)}${sub(72, 492, ['Follow his sleigh around the', 'world on Christmas Eve.'])}${site(72, 590, 'ldu.forcequit.xyz/santa')}${framed('santa', 640, 236, 500, 'santa')}`),
  'og-games.png': page(`${title(70, 268, ['Christmas games'], 96)}${sub(73, 322, ['Three quick games for the long, warm nights before Christmas.'], 30)}
    ${framed('street', 70, 390, 320, 'a')}${framed('dash', 440, 390, 320, 'b')}${framed('fire', 810, 390, 320, 'c')}`),
  'og-leaderboard.png': page(`${title(70, 300, ['Games', 'leaderboard'], 92)}${sub(72, 492, ['Who’s got the most stars?'])}${site(72, 572)}
    <g transform="translate(700 250)">
      <g font-family="${NARROW}" font-weight="800" text-anchor="middle">
        <rect x="0" y="120" width="140" height="180" rx="10" fill="#cfd6dc"/><text x="70" y="220" font-size="88" fill="#2a1d12">2</text>
        <rect x="150" y="40" width="140" height="260" rx="10" fill="#f0b429"/><text x="220" y="160" font-size="104" fill="#2a1d12">1</text>
        <rect x="300" y="170" width="140" height="130" rx="10" fill="#e0a070"/><text x="370" y="262" font-size="80" fill="#2a1d12">3</text>
      </g>
      <path transform="translate(220 -20) scale(2.6)" d="M0-14l4.1 8.4 9.2 1.3-6.7 6.5 1.6 9.2L0 7.1-8.2 11.4l1.6-9.2-6.7-6.5 9.2-1.3z" fill="#ffcf5a"/>
      <path transform="translate(70 70) scale(1.7)" d="M0-14l4.1 8.4 9.2 1.3-6.7 6.5 1.6 9.2L0 7.1-8.2 11.4l1.6-9.2-6.7-6.5 9.2-1.3z" fill="#ffcf5a" opacity="0.85"/>
      <path transform="translate(370 125) scale(1.4)" d="M0-14l4.1 8.4 9.2 1.3-6.7 6.5 1.6 9.2L0 7.1-8.2 11.4l1.6-9.2-6.7-6.5 9.2-1.3z" fill="#ffcf5a" opacity="0.7"/>
      ${elf(-80, 170, 80)}
    </g>`),
};

for (const [name, svg] of Object.entries(images)) {
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out(name));
  console.log(`Wrote public/assets/${name}`);
}
