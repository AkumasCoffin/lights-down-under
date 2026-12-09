// Renders public/assets/og.png (the link-preview image). Run: npm run og
import path from 'node:path';
import sharp from 'sharp';
import { root } from '../server/config.js';

const W = 1200, H = 630;
const colors = ['#ff5a5f', '#ffb547', '#4cd08a', '#5ab8ff', '#ff7bd5'];
let wire = '', bulbs = '', n = 0;
const swags = 6, span = W / swags, sag = 70;
for (let i = 0; i < swags; i++) {
  const x0 = i * span, x1 = x0 + span, cx = x0 + span / 2;
  wire += `<path d="M${x0} 40 Q ${cx} ${40 + sag * 2} ${x1} 40" fill="none" stroke="#2c4a37" stroke-width="4"/>`;
  for (const t of [0.2, 0.5, 0.8]) {
    const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t ** 2 * x1;
    const y = 40 + 2 * (1 - t) * t * sag * 2;
    const c = colors[n++ % colors.length];
    bulbs += `<g transform="translate(${x} ${y})">
      <circle cx="0" cy="34" r="34" fill="${c}" opacity="0.35" filter="url(#blur)"/>
      <rect x="-8" y="0" width="16" height="13" rx="3" fill="#3a5243"/>
      <path d="M0 10 C 16 16 20 36 0 58 C -20 36 -16 16 0 10 Z" fill="${c}"/>
    </g>`;
  }
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><filter id="blur" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="12"/></filter></defs>
  <rect width="${W}" height="${H}" fill="#0f2230"/>
  ${wire}${bulbs}
  <text x="80" y="420" font-family="Arial Narrow, Roboto Condensed, Helvetica, Arial, sans-serif" font-weight="800" font-size="104" fill="#fff4dd" letter-spacing="-2">Lights Down Under</text>
  <text x="84" y="490" font-family="Helvetica, Arial, sans-serif" font-size="38" fill="#b9c7bf">Christmas light displays across Australia</text>
</svg>`;
await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(path.join(root, 'public/assets/og.png'));
console.log('Wrote public/assets/og.png');
