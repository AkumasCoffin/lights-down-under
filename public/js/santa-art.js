// Drawings for the Santa Tracker. Plain SVG strings, all written here (nothing from outside),
// animated with CSS in santa.css.

const deer = (x) => `<g class="deer" transform="translate(${x} 0)">
  <g class="deer-legs deer-legs--back"><path d="M4 30l-3 9M8 30l1 9"/></g>
  <g class="deer-legs deer-legs--front"><path d="M20 30l2 9M24 30l4 8"/></g>
  <path class="deer-body" d="M2 24c1-6 8-8 16-7l6-1c2-5 5-8 9-8l2 2-3 2c2 1 3 3 3 5l4 1 0 3-5 1c-2 2-4 3-7 3l-2 5c-6 2-14 2-20 0z"/>
  <path class="deer-antler" d="M30 9l-3-6M30 9l1-6M30 9l5-4M27 5l-3 0"/>
  <circle class="deer-eye" cx="33" cy="13" r="1"/>
</g>`;

/** Santa, sleigh and two reindeer, facing right. The front one is Rudolph. */
export const sleigh = `<svg viewBox="0 0 150 48" aria-hidden="true">
  <path class="rein" d="M44 22 Q66 12 84 18 Q100 12 118 16"/>
  ${deer(70)}
  ${deer(108)}
  <circle class="rudolph" cx="150" cy="17" r="2.6"/>
  <g class="santa">
    <path class="sack" d="M4 14c-3-7 4-12 10-10 4 1 5 6 2 10z"/>
    <circle class="santa-face" cx="26" cy="11" r="5.5"/>
    <path class="santa-beard" d="M20.5 12c1 6 10 6 11 0-3 2-8 2-11 0z"/>
    <path class="santa-hat" d="M20 9c1-7 9-9 14-4l4 5-3 1c-3-2-9-3-15-2z"/>
    <circle class="santa-pom" cx="37" cy="11" r="2.2"/>
    <path class="santa-arm" d="M30 19 L40 21"/>
  </g>
  <path class="sleigh-body" d="M2 16h38c3 0 4 3 3 5l-4 10H12C6 31 2 27 2 22z"/>
  <path class="sleigh-trim" d="M5 21h34"/>
  <path class="runner" d="M0 38h40c4 0 7-3 8-7M10 31v7M32 31v7"/>
</svg>`;

/** Penguin in a Santa hat and scarf. */
export const penguin = `<svg viewBox="0 0 40 52" aria-hidden="true">
  <ellipse class="pg-foot" cx="14" cy="49" rx="5" ry="2.2"/><ellipse class="pg-foot" cx="26" cy="49" rx="5" ry="2.2"/>
  <path class="pg-wing pg-wing--l" d="M8 26 Q1 35 7 42 Q9 33 11 29z"/>
  <path class="pg-wing pg-wing--r" d="M32 26 Q39 35 33 42 Q31 33 29 29z"/>
  <ellipse class="pg-body" cx="20" cy="32" rx="13" ry="17"/>
  <ellipse class="pg-belly" cx="20" cy="35" rx="8.5" ry="12.5"/>
  <circle class="pg-body" cx="20" cy="15" r="10"/>
  <ellipse class="pg-belly" cx="20" cy="17" rx="6.5" ry="6"/>
  <circle class="pg-eye" cx="17.4" cy="15.5" r="1.4"/><circle class="pg-eye" cx="22.6" cy="15.5" r="1.4"/>
  <path class="pg-beak" d="M17.6 18.6h4.8L20 21.6z"/>
  <path class="pg-scarf" d="M10.5 23 Q20 27.5 29.5 23 L29.5 26.5 Q20 31 10.5 26.5z"/><path class="pg-scarf" d="M25 26l2 8-4 0z"/>
  <path class="hat-red" d="M11 10 Q19 -3 31 6 L35 12 Q25 7 11 11.5z"/>
  <rect class="hat-white" x="9.5" y="8.6" width="21" height="4" rx="2"/><circle class="hat-white" cx="35" cy="12" r="2.6"/>
</svg>`;

const elfBody = (arms) => `<svg viewBox="0 0 44 64" aria-hidden="true">
  <path class="elf-leg" d="M15 48h5v9h-5zM24 48h5v9h-5z"/>
  <path class="elf-stripe" d="M15 51h5M24 51h5M15 54h5M24 54h5"/>
  <path class="elf-shoe" d="M12 57h9v3h-6c-3 0-5-1-5-4zM23 57h9c1 3-1 4-3 4h-6z"/>
  <path class="elf-coat" d="M12 33h20l4 16H8z"/>
  <rect class="elf-belt" x="9.5" y="42" width="25" height="3.4" rx="1"/><rect class="elf-buckle" x="19.5" y="41.3" width="5" height="4.8" rx="1"/>
  <path class="elf-collar" d="M12 33l3 4 3-4 4 4 4-4 3 4 3-4z"/>
  ${arms}
  <path class="elf-ear" d="M13 23l-7-5 6 9zM31 23l7-5-6 9z"/>
  <circle class="elf-face" cx="22" cy="24" r="9"/>
  <circle class="elf-cheek" cx="17" cy="27" r="1.8"/><circle class="elf-cheek" cx="27" cy="27" r="1.8"/>
  <circle class="elf-eye" cx="19" cy="23" r="1.2"/><circle class="elf-eye" cx="25" cy="23" r="1.2"/>
  <path class="elf-smile" d="M18.5 27.5 Q22 30.5 25.5 27.5"/>
  <path class="elf-hat" d="M12 19 Q18 -2 38 5 Q29 8 32 19z"/>
  <rect class="elf-hat-band" x="11" y="17" width="22" height="4" rx="2"/>
  <circle class="elf-bell" cx="38" cy="5" r="2.8"/>
</svg>`;

/** An elf waving. */
export const elfWave = elfBody(`<path class="elf-arm" d="M12 36l-5 8"/><path class="elf-arm elf-arm--wave" d="M32 36l6-9"/><circle class="elf-hand elf-arm--wave" cx="38.5" cy="26" r="2.4"/>`);

/** An elf holding up a present. */
export const elfGift = elfBody(`<path class="elf-arm" d="M12 36L6 8M32 36l6-28"/>
  <g class="elf-gift"><rect class="gift-red" x="5" y="-10" width="34" height="17" rx="2"/><path class="gift-ribbon" d="M22 -10v17M5 -1.5h34"/><path class="gift-bow" d="M22 -10c-6-6-11 0-4 1M22 -10c6-6 11 0 4 1"/></g>`)
  .replace('viewBox="0 0 44 64"', 'viewBox="0 -18 44 82"');

/** Candy cane with moving stripes. */
export const cane = `<svg viewBox="0 0 30 80" aria-hidden="true">
  <path class="cane-white" d="M21 77V24a8.5 8.5 0 0 0-17 0v4"/>
  <path class="cane-red" d="M21 77V24a8.5 8.5 0 0 0-17 0v4"/>
</svg>`;

/** A wrapped present, in one of the bulb colours. */
export const present = (color = 'red') => `<svg viewBox="0 0 24 24" aria-hidden="true" class="present present--${color}">
  <rect class="present-box" x="3" y="9" width="18" height="13" rx="2"/>
  <rect class="present-lid" x="2" y="6.5" width="20" height="4.5" rx="1.5"/>
  <path class="present-ribbon" d="M12 6.5V22"/>
  <path class="present-bow" d="M12 6.5C8 1 4 5 8.5 6.5M12 6.5c4-5.5 8-1.5 3.5 0"/>
</svg>`;

/** Santa's workshop at the North Pole, with its striped pole. */
export const workshop = `<svg viewBox="0 0 90 64" aria-hidden="true">
  <path class="ws-snow-ground" d="M0 58c15-5 30-5 45-2s30 3 45-1v9H0z"/>
  <rect class="ws-wall" x="14" y="30" width="46" height="26"/>
  <path class="ws-roof" d="M8 32L37 10l29 22z"/>
  <path class="ws-roof-snow" d="M8 32L37 10l29 22c-6-2-8 1-12-1s-6 2-11 0-7 2-12 0-6 2-10 0-5 2-11-1z"/>
  <rect class="ws-door" x="32" y="40" width="10" height="16" rx="5"/>
  <rect class="ws-window" x="19" y="37" width="9" height="8" rx="1"/><rect class="ws-window" x="46" y="37" width="9" height="8" rx="1"/>
  <path class="ws-chimney" d="M50 20v-9h7v14"/>
  <circle class="ws-smoke" cx="54" cy="6" r="3"/><circle class="ws-smoke ws-smoke--2" cx="58" cy="1" r="2.4"/>
  <path class="pole-white" d="M76 58V18"/><path class="pole-red" d="M76 58V18"/>
  <circle class="pole-ball" cx="76" cy="16" r="3.4"/>
</svg>`;
