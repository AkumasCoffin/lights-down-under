// Light Up the Street: the streets, the decorations, what each owner asks for, and how the judges score.
// No drawing here, so the tests (and the elves' best score) can use it as is.

/** The spots on a house that can be decorated, and what can go in each. */
export const SPOTS = {
  roofline: { name: 'Roofline', items: ['string', 'chase'] },
  eaves: { name: 'Gutter', items: ['icicles', 'garland'] },
  roof: { name: 'Roof', items: ['net', 'sleigh', 'sign'] },
  peak: { name: 'Top of the roof', items: ['star', 'roofSanta'] },
  chimney: { name: 'Chimney', items: ['chimney'] },
  windows: { name: 'Windows', items: ['string', 'candles'] },
  door: { name: 'Front door', items: ['doorWreath', 'garland'] },
  wall: { name: 'Side wall', items: ['projector'] },
  fence: { name: 'Front fence', items: ['string', 'wreaths', 'garland'] },
  yardL: { name: 'Front yard, left', items: ['santa', 'reindeer', 'roos', 'flamingo', 'tree', 'snowman', 'nativity', 'presents', 'barbie', 'croc', 'hoist'] },
  yardR: { name: 'Front yard, right', items: ['santa', 'reindeer', 'roos', 'flamingo', 'tree', 'snowman', 'nativity', 'presents', 'barbie', 'croc', 'hoist'] },
  path: { name: 'Front path', items: ['pathLights', 'canes'] },
  letterbox: { name: 'Letterbox', items: ['letterbox'] },
  driveway: { name: 'Driveway', items: ['ute', 'presents'] },
  palm: { name: 'Palm tree', items: ['palm'] },
};
export const SPOT_IDS = Object.keys(SPOTS);

/**
 * The houses' styles, and which spots each has (no chimney on a Queenslander, a beach shack or a
 * two-storey, and only the shack has a palm out the front).
 */
const ALL_BUT = (...not) => SPOT_IDS.filter((s) => !not.includes(s));
export const STYLES = {
  cottage: { name: 'Weatherboard cottage', spots: ALL_BUT('palm') },
  brick: { name: 'Brick veneer', spots: ALL_BUT('palm') },
  queenslander: { name: 'Queenslander', spots: ALL_BUT('palm', 'chimney') },
  shack: { name: 'Beach shack', spots: ALL_BUT('chimney') },
  twostorey: { name: 'Two-storey', spots: ALL_BUT('palm', 'chimney') },
};

/**
 * Decorations: how much of the house's power they draw, their colour (for the colour requests),
 * and tags: aussie, blowup.
 */
export const ITEMS = {
  string: { name: 'String lights', power: 2 },
  chase: { name: 'Chasing rainbow lights', power: 3, colour: 'multi' },
  icicles: { name: 'Icicle lights', power: 3, colour: 'white' },
  garland: { name: 'Lit-up garland', power: 1, colour: 'green' },
  net: { name: 'Net lights over the roof', power: 4, colour: 'white' },
  sleigh: { name: 'Santa’s sleigh and reindeer', power: 4, colour: 'red' },
  sign: { name: '“Merry Xmas” sign', power: 3, colour: 'red' },
  star: { name: 'Big gold star', power: 2, colour: 'gold' },
  roofSanta: { name: 'Blow-up Santa on the roof', power: 3, colour: 'red', blowup: true },
  chimney: { name: 'Chimney lights', power: 1, colour: 'warm' },
  candles: { name: 'Window candles', power: 1, colour: 'warm' },
  doorWreath: { name: 'Door wreath', power: 1, colour: 'green' },
  projector: { name: 'Snowflake projector', power: 2, colour: 'white' },
  wreaths: { name: 'Light-up wreaths', power: 1, colour: 'green' },
  santa: { name: 'Blow-up Santa', power: 4, colour: 'red', blowup: true },
  reindeer: { name: 'Light-up reindeer', power: 3, colour: 'warm' },
  roos: { name: 'Light-up kangaroos', power: 3, colour: 'white', aussie: true },
  flamingo: { name: 'Blow-up flamingo in a Santa hat', power: 2, colour: 'pink', blowup: true },
  tree: { name: 'Lit-up tree', power: 3, colour: 'multi' },
  snowman: { name: 'Blow-up snowman', power: 3, colour: 'white', blowup: true },
  nativity: { name: 'Nativity scene', power: 2, colour: 'warm' },
  presents: { name: 'Light-up presents', power: 1, colour: 'multi' },
  barbie: { name: 'Santa at the barbie', power: 3, colour: 'red', aussie: true },
  croc: { name: 'Blow-up croc in a Santa hat', power: 3, colour: 'green', blowup: true, aussie: true },
  hoist: { name: 'Hills Hoist Christmas tree', power: 3, colour: 'multi', aussie: true },
  pathLights: { name: 'Path lights', power: 1, colour: 'warm' },
  canes: { name: 'Candy cane path', power: 1, colour: 'red' },
  letterbox: { name: 'Wrapped letterbox', power: 1, colour: 'red' },
  ute: { name: 'Ute covered in lights', power: 4, colour: 'multi', aussie: true },
  palm: { name: 'Palm tree wrapped in lights', power: 2, colour: 'warm', aussie: true },
};

/** Colours for string lights. */
export const COLOURS = { multi: 'Multicolour', warm: 'Warm white', blue: 'Icy blue', redgreen: 'Red and green' };

/** A decoration: { item, colour? }. Its colour, for the colour requests. */
export const colourOf = (d) => (d.item === 'string' ? d.colour : ITEMS[d.item].colour);
/** One key per kind of decoration in the tray (string lights by colour). */
export const keyOf = (d) => (d.item === 'string' ? `string.${d.colour}` : d.item);
export const fromKey = (k) => (k.startsWith('string.') ? { item: 'string', colour: k.slice(7) } : { item: k });
export const nameOf = (d) => (d.item === 'string' ? `${COLOURS[d.colour]} string lights` : ITEMS[d.item].name);

const placed = (decor) => Object.values(decor).filter(Boolean);
export const powerOf = (decor) => placed(decor).reduce((n, d) => n + ITEMS[d.item].power, 0);
const has = (decor, ...items) => placed(decor).some((d) => items.includes(d.item));

/** How many decorations light a house right up; the judges give the full 50 for this many. */
export const FULL = 6;

/**
 * What owners ask for. `check` says whether a house's decorations give them it; `allows` (for the
 * colour requests) says whether one decoration fits, so the game can say so as you hold it there.
 */
export const REQUESTS = {
  star: {
    text: () => 'Gotta have something up on top of the roof, mate. Non-negotiable.',
    check: (decor) => Boolean(decor.peak),
  },
  kids: {
    text: () => 'The kids want stuff on both sides of the yard, and a Santa or a reindeer, or I’ll never hear the end of it.',
    check: (decor) => Boolean(decor.yardL && decor.yardR) && [decor.yardL, decor.yardR].some((d) => d.item === 'santa' || d.item === 'reindeer'),
  },
  big: {
    text: () => 'Go nuts. I want nine things lit up, minimum. Like the footy ground.',
    check: (decor) => placed(decor).length >= 9,
  },
  blueWhite: {
    text: () => 'Blue and white only. Gotta keep it looking cool when it’s 40 degrees out.',
    allows: (d) => ['blue', 'white', 'warm'].includes(colourOf(d)),
    check: (decor) => placed(decor).length > 0 && placed(decor).every((d) => REQUESTS.blueWhite.allows(d)),
  },
  classy: {
    text: () => 'Nothing tacky, love. Warm white and gold, and no blow-up rubbish on my lawn.',
    allows: (d) => ['warm', 'white', 'gold'].includes(colourOf(d)) && !ITEMS[d.item].blowup,
    check: (decor) => placed(decor).length > 0 && placed(decor).every((d) => REQUESTS.classy.allows(d)),
  },
  redGreen: {
    text: () => 'Proper Christmas colours. Red and green string lights, none of this fancy stuff.',
    allows: (d) => d.item !== 'string' || d.colour === 'redgreen',
    check: (decor) => placed(decor).some((d) => d.item === 'string') && placed(decor).every((d) => REQUESTS.redGreen.allows(d)),
  },
  bill: {
    limit: (fuse) => Math.floor(fuse * 0.6),
    text: (fuse) => `Go easy on the power, the last bill nearly killed me. ${REQUESTS.bill.limit(fuse)} power, tops.`,
    check: (decor, fuse) => placed(decor).length > 0 && powerOf(decor) <= REQUESTS.bill.limit(fuse),
  },
  aussie: {
    text: () => 'Make it a proper Aussie Christmas. Two Aussie things at least: roos, a Hills Hoist, the ute, a croc, a palm, Santa on the barbie.',
    check: (decor) => placed(decor).filter((d) => ITEMS[d.item].aussie).length >= 2,
  },
  roofShow: {
    text: () => 'The whole roof, mate. Roofline, gutter and something on the roof itself.',
    check: (decor) => Boolean(decor.roofline && decor.eaves && decor.roof),
  },
  traditional: {
    text: () => 'A proper old-fashioned Christmas: a tree, a nativity, and a wreath on the front door.',
    check: (decor) => has(decor, 'tree') && has(decor, 'nativity') && decor.door?.item === 'doorWreath',
  },
  welcome: {
    text: () => 'Light the way in for the visitors and the postie: the path, the letterbox and the front door.',
    check: (decor) => Boolean(decor.path && decor.letterbox && decor.door),
  },
};

/**
 * The streets, easiest first. Each house: owner, what they ask for, and the house's style.
 * `tray`: what you get to decorate the street with (string lights by colour, as string.<colour>).
 */
export const STREETS = [
  {
    name: 'Practice Lane', fuse: 14,
    houses: [['Shazza and Bazza', 'star', 'cottage'], ['Davo', 'kids', 'brick']],
    tray: {
      'string.multi': 2, 'string.warm': 1, icicles: 1, star: 1, santa: 1, reindeer: 1, tree: 1,
      candles: 1, doorWreath: 1, pathLights: 1, presents: 1, wreaths: 1,
    },
  },
  {
    name: 'Holly Street', fuse: 14,
    houses: [['Big Kev', 'redGreen', 'brick'], ['Tracey-Lee and the kids', 'big', 'queenslander'], ['Macca', 'blueWhite', 'twostorey']],
    tray: {
      'string.redgreen': 2, 'string.multi': 1, 'string.blue': 1, icicles: 1, garland: 2, net: 1, star: 1, roofSanta: 1,
      candles: 1, doorWreath: 1, projector: 1, santa: 1, reindeer: 1, roos: 1, snowman: 1, presents: 2,
      canes: 1, pathLights: 1, letterbox: 1,
    },
  },
  {
    name: 'Tinsel Crescent', fuse: 13,
    houses: [['Aunty Bev', 'classy', 'twostorey'], ['Robbo and Kylie', 'aussie', 'shack'], ['Gazza', 'bill', 'cottage']],
    tray: {
      'string.warm': 2, 'string.multi': 1, icicles: 1, garland: 1, star: 1, chimney: 1,
      candles: 1, doorWreath: 1, projector: 1, reindeer: 1, nativity: 1, roos: 1, barbie: 1, hoist: 1,
      palm: 1, ute: 1, pathLights: 1, presents: 1, letterbox: 1,
    },
  },
  {
    name: 'Reindeer Road', fuse: 12,
    houses: [['Jase and Kayleen', 'roofShow', 'queenslander'], ['Uncle Trev', 'blueWhite', 'brick'], ['Narelle', 'traditional', 'cottage'], ['Stevo', 'redGreen', 'shack']],
    tray: {
      'string.multi': 1, 'string.blue': 1, 'string.redgreen': 2, chase: 1, icicles: 2, garland: 1, net: 1, sleigh: 1,
      star: 1, chimney: 1, candles: 1, doorWreath: 1, projector: 1, wreaths: 1, tree: 1, nativity: 1, reindeer: 1,
      snowman: 1, flamingo: 1, presents: 2, pathLights: 1, canes: 1, letterbox: 1,
    },
  },
  {
    name: 'Mistletoe Way', fuse: 11,
    houses: [['Mrs Henderson from number 12', 'classy', 'brick'], ['Thommo', 'big', 'twostorey'], ['Deb and Wayne', 'welcome', 'queenslander'], ['Muzza', 'aussie', 'shack']],
    tray: {
      'string.warm': 2, 'string.multi': 2, chase: 1, icicles: 1, garland: 2, net: 1, sign: 1, star: 1, roofSanta: 1,
      chimney: 1, candles: 1, doorWreath: 1, projector: 1, wreaths: 1, nativity: 1, tree: 1, santa: 1, roos: 1,
      barbie: 1, hoist: 1, presents: 2, pathLights: 1, canes: 1, letterbox: 1, palm: 1, ute: 1,
    },
  },
];

/** A house with nothing on it yet: each of its style's spots, empty. */
export const emptyHouse = (style) => Object.fromEntries(STYLES[style].spots.map((s) => [s, null]));

/** What's left in the tray once the houses have their decorations. */
export function trayLeft(street, decor) {
  const left = { ...street.tray };
  for (const d of decor.flatMap(placed)) left[keyOf(d)] = (left[keyOf(d)] || 0) - 1;
  return left;
}

/** The judges' score for one house, out of 100, with what they'd say. */
export function scoreHouse(decor, request, fuse) {
  const power = powerOf(decor);
  if (power > fuse) return { score: 0, blown: true, met: false, comment: 'Fuse blew. The whole joint’s gone dark!' };
  const filled = placed(decor).length;
  const coverage = Math.round((Math.min(filled, FULL) / FULL) * 50);
  const met = REQUESTS[request].check(decor, fuse);
  const variety = new Set(placed(decor).map((d) => d.item)).size >= 3 ? 10 : 0;
  const score = coverage + (met ? 40 : 0) + variety;
  let comment;
  if (!filled) comment = 'Not even one fairy light? Fair dinkum.';
  else if (!met) comment = 'Looks alright, but it’s not what they asked for.';
  else if (score >= 95) comment = 'Absolute ripper! People’ll drive in from three suburbs over.';
  else if (score >= 80) comment = 'Bloody beauty. Just what they wanted.';
  else comment = 'Did what they asked, but it’s a bit bare, mate.';
  return { score, blown: false, met, comment, coverage, variety };
}

export const streetScore = (scores) => Math.round(scores.reduce((n, s) => n + s, 0) / scores.length);
/** The street's score, unrounded, so the elves' search can tell small steps apart. */
const rawScore = (street, decor) => street.houses.reduce((n, [, request], i) => n + scoreHouse(decor[i], request, street.fuse).score, 0);

/**
 * The elves' best: how well the tray can be shared out. A search from several fresh starts: try a
 * change, keep it if it's no worse, and early on sometimes even if it is (so it doesn't get stuck
 * on a street that needs things moved around). The same every time, so everyone's stars mean the same.
 */
export function bestPossible(street, { tries = 10, steps = 12000 } = {}) {
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  const keys = Object.keys(street.tray);
  const spotsFor = (d, hi) => STYLES[street.houses[hi][2]].spots.filter((s) => SPOTS[s].items.includes(d.item));
  let best = -1;
  let bestDecor = null;
  for (let t = 0; t < tries; t++) {
    const decor = street.houses.map(([, , style]) => emptyHouse(style));
    const left = { ...street.tray };
    let score = rawScore(street, decor);
    let top = score;
    let topDecor = decor.map((d) => ({ ...d }));
    for (let s = 0; s < steps; s++) {
      const heat = 30 * (1 - s / steps) ** 2;
      const hi = rnd(decor.length);
      let undo;
      if (rnd(3) < 2) {
        // Put something from the tray into a spot (what was there goes back)
        const k = keys[rnd(keys.length)];
        if (left[k] <= 0) continue;
        const d = fromKey(k);
        const spots = spotsFor(d, hi);
        if (!spots.length) continue;
        const spot = spots[rnd(spots.length)];
        const was = decor[hi][spot];
        decor[hi][spot] = d; left[k]--;
        if (was) left[keyOf(was)]++;
        undo = () => { decor[hi][spot] = was; left[k]++; if (was) left[keyOf(was)]--; };
      } else {
        // Take something off
        const full = Object.keys(decor[hi]).filter((sp) => decor[hi][sp]);
        if (!full.length) continue;
        const spot = full[rnd(full.length)];
        const was = decor[hi][spot];
        decor[hi][spot] = null; left[keyOf(was)]++;
        undo = () => { decor[hi][spot] = was; left[keyOf(was)]--; };
      }
      const next = rawScore(street, decor);
      if (next >= score || rnd(1000) < 1000 * Math.exp((next - score) / Math.max(heat, 0.01))) score = next; else undo();
      if (score > top) { top = score; topDecor = decor.map((d) => ({ ...d })); }
    }
    if (top > best) { best = top; bestDecor = topDecor; }
  }
  return { best: Math.round(best / street.houses.length), decor: bestDecor };
}

/** Stars: against the elves' best on that street. */
export function starsFor(score, best) {
  if (score >= best - 2) return 3;
  if (score >= best * 0.8) return 2;
  if (score >= best * 0.55) return 1;
  return 0;
}
