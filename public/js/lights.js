// The festoon string that hangs off the top bar, plus the bulb used for map markers.

export const BULB_COLORS = ['red', 'amber', 'green', 'blue', 'pink'];

const NS = 'http://www.w3.org/2000/svg';
const BULB_PATH = 'M0 3.5 C 5.2 5.5 6.4 12 0 19 C -6.4 12 -5.2 5.5 0 3.5 Z';

function el(name, attrs) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/** Draws swags of wire with hanging bulbs across the container's width. */
export function drawFestoon(container, { animate = true } = {}) {
  const width = Math.max(container.clientWidth, 320);
  const swag = width < 600 ? 110 : 150;
  const count = Math.ceil(width / swag);
  const span = width / count;
  const sag = 16;
  const svgEl = el('svg', { viewBox: `0 0 ${width} 46`, preserveAspectRatio: 'none' });

  let n = 0;
  const bulbs = [];
  const step = Math.max(8, Math.round(1200 / (count * 3)));
  for (let i = 0; i < count; i++) {
    const x0 = i * span;
    const x1 = x0 + span;
    const cx = (x0 + x1) / 2;
    svgEl.append(el('path', { class: 'wire', d: `M${x0} 2 Q ${cx} ${2 + sag * 2} ${x1} 2` }));

    for (const t of [0.22, 0.5, 0.78]) {
      // Point and slope on the quadratic curve.
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t ** 2 * x1;
      const y = (1 - t) ** 2 * 2 + 2 * (1 - t) * t * (2 + sag * 2) + t ** 2 * 2;
      const slope = (2 * (1 - t) * (sag * 2) - 2 * t * (sag * 2)) / span;
      const angle = Math.atan(slope) * (180 / Math.PI) * 0.6;
      const color = BULB_COLORS[n % BULB_COLORS.length];
      const g = el('g', {
        class: 'bulb',
        transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle.toFixed(1)})`,
        style: `--c: var(--${color}); --d: ${n * step}ms`,
      });
      g.append(
        el('circle', { class: 'glow', cx: 0, cy: 12, r: 10 }),
        el('rect', { class: 'cap', x: -2.6, y: 0, width: 5.2, height: 4.5, rx: 1 }),
        el('path', { class: 'glass', d: BULB_PATH }),
      );
      svgEl.append(g);
      bulbs.push(g);
      n++;
    }
  }

  container.replaceChildren(svgEl);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!animate || reduce) {
    container.classList.add('is-on');
    for (const b of bulbs) b.style.setProperty('--d', '0ms');
  } else {
    container.classList.remove('is-on');
    requestAnimationFrame(() => requestAnimationFrame(() => container.classList.add('is-on')));
  }
}

export function mountFestoon(container) {
  drawFestoon(container, { animate: true });
  let lastWidth = container.clientWidth;
  let timer;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (Math.abs(container.clientWidth - lastWidth) < 40) return;
      lastWidth = container.clientWidth;
      drawFestoon(container, { animate: false });
    }, 150);
  });
}

/** Static SVG markup for a map marker bulb. */
export function bulbMarkup(color) {
  return `<svg class="marker-bulb" viewBox="-11 -3 22 30" style="--c: var(--${color})" aria-hidden="true">
    <circle class="marker-glow" cx="0" cy="13" r="10"/>
    <rect class="marker-cap" x="-3" y="-1" width="6" height="5.5" rx="1.2"/>
    <path class="marker-glass" d="M0 3.5 C 6.5 6 8 14 0 24 C -8 14 -6.5 6 0 3.5 Z"/>
    <path class="marker-shine" d="M-2.5 8 C -3.6 10 -3.6 13 -2.4 15"/>
  </svg>`;
}

export function colorFor(id) {
  return BULB_COLORS[Math.abs(Number(id) || 0) % BULB_COLORS.length];
}
