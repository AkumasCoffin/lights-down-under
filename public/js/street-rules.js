// Light Up the Street: the streets, the decorations, what each owner asks for, and how the judges score.
// No drawing here, so the tests (and the "best possible" score) can use it as is.

/** The spots on a house that can be decorated, and what can go in each. */
export const SLOTS = {
  roof: { name: 'Roofline', items: ['string', 'icicles', 'chase'] },
  peak: { name: 'Top of the roof', items: ['star', 'roofSanta'] },
  windows: { name: 'Windows', items: ['string', 'candles'] },
  fence: { name: 'Front fence', items: ['string', 'wreaths'] },
  yardL: { name: 'Front yard, left', items: ['santa', 'reindeer', 'roos', 'flamingo', 'canes', 'tree'] },
  yardR: { name: 'Front yard, right', items: ['santa', 'reindeer', 'roos', 'flamingo', 'canes', 'tree'] },
};
export const SLOT_IDS = Object.keys(SLOTS);

/** Decorations: price, and how much of the house's power they draw. */
export const ITEMS = {
  string: { name: 'String lights', cost: 30, power: 2 },
  icicles: { name: 'Icicle lights', cost: 40, power: 3, colour: 'white' },
  chase: { name: 'Chasing rainbow lights', cost: 45, power: 3, colour: 'multi' },
  star: { name: 'Big gold star', cost: 25, power: 2, colour: 'gold' },
  roofSanta: { name: 'Santa on the roof', cost: 40, power: 3, colour: 'red' },
  candles: { name: 'Window candles', cost: 20, power: 1, colour: 'warm' },
  wreaths: { name: 'Light-up wreaths', cost: 25, power: 1, colour: 'green' },
  santa: { name: 'Blow-up Santa', cost: 60, power: 4, colour: 'red' },
  reindeer: { name: 'Light-up reindeer', cost: 45, power: 3, colour: 'warm' },
  roos: { name: 'Light-up kangaroos', cost: 50, power: 3, colour: 'white' },
  flamingo: { name: 'Blow-up flamingo in a Santa hat', cost: 30, power: 2, colour: 'pink' },
  canes: { name: 'Candy cane path', cost: 20, power: 1, colour: 'red' },
  tree: { name: 'Lit-up tree', cost: 35, power: 3, colour: 'multi' },
};

/** Colours for string lights. */
export const COLOURS = { multi: 'Multicolour', warm: 'Warm white', blue: 'Icy blue', redgreen: 'Red and green' };

/** A decoration in a slot: { item, colour? }. Its colour, for the colour requests. */
export const colourOf = (d) => (d.item === 'string' ? d.colour : ITEMS[d.item].colour);

export const powerOf = (decor) => Object.values(decor).reduce((n, d) => n + (d ? ITEMS[d.item].power : 0), 0);
export const costOf = (decor) => Object.values(decor).reduce((n, d) => n + (d ? ITEMS[d.item].cost : 0), 0);
const placed = (decor) => Object.values(decor).filter(Boolean);

/**
 * What owners ask for. `check` says whether a house's decorations give them it; `allows` (for the
 * colour requests) says whether one decoration fits, so the picker can say so before you choose.
 */
export const REQUESTS = {
  star: {
    text: () => 'Gotta have something up on top of the roof, mate. Non-negotiable.',
    check: (decor) => Boolean(decor.peak),
    // (A star or Santa up top both count.)
  },
  kids: {
    text: () => 'The kids want stuff on both sides of the yard, and a Santa or a reindeer, or I’ll never hear the end of it.',
    check: (decor) => Boolean(decor.yardL && decor.yardR) && [decor.yardL, decor.yardR].some((d) => d.item === 'santa' || d.item === 'reindeer'),
  },
  big: {
    text: () => 'Go nuts. I want every spot lit up like the footy ground.',
    check: (decor) => placed(decor).length === SLOT_IDS.length,
  },
  blueWhite: {
    text: () => 'Blue and white only. Gotta keep it looking cool when it’s 40 degrees out.',
    allows: (d) => ['blue', 'white', 'warm'].includes(colourOf(d)),
    check: (decor) => placed(decor).length > 0 && placed(decor).every((d) => REQUESTS.blueWhite.allows(d)),
  },
  classy: {
    text: () => 'Nothing tacky, love. Warm white and gold, and no blow-up rubbish on my lawn.',
    allows: (d) => ['warm', 'white', 'gold'].includes(colourOf(d)),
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
};

/** The streets, easiest first. Each house: an owner, what they ask for, and its fuse. */
export const STREETS = [
  { name: 'Practice Lane', budget: 330, fuse: 12, houses: [['Shazza and Bazza', 'star'], ['Davo', 'kids']] },
  { name: 'Holly Street', budget: 400, fuse: 12, houses: [['Big Kev', 'redGreen'], ['Tracey-Lee and the kids', 'big'], ['Macca', 'blueWhite']] },
  { name: 'Tinsel Crescent', budget: 350, fuse: 11, houses: [['Aunty Bev', 'classy'], ['Robbo and Kylie', 'kids'], ['Gazza', 'bill']] },
  { name: 'Reindeer Road', budget: 460, fuse: 10, houses: [['Jase and Kayleen', 'big'], ['Uncle Trev', 'blueWhite'], ['Narelle', 'kids'], ['Stevo', 'redGreen']] },
  { name: 'Mistletoe Way', budget: 400, fuse: 9, houses: [['Mrs Henderson from number 12', 'classy'], ['Thommo', 'big'], ['Deb and Wayne', 'bill'], ['Muzza', 'kids']] },
];

/** The judges' score for one house, out of 100, with what they'd say. */
export function scoreHouse(decor, request, fuse) {
  const power = powerOf(decor);
  if (power > fuse) return { score: 0, blown: true, met: false, comment: 'Fuse blew. The whole joint’s gone dark!' };
  const filled = placed(decor).length;
  const coverage = Math.round((filled / SLOT_IDS.length) * 50);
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

/** Every way to decorate one house (each slot empty or any decoration that fits it). */
function allDecorations() {
  const choices = SLOT_IDS.map((slot) => [null, ...SLOTS[slot].items.flatMap((item) => (item === 'string'
    ? Object.keys(COLOURS).map((colour) => ({ item, colour }))
    : [{ item }]))]);
  const out = [];
  const walk = (i, decor) => {
    if (i === SLOT_IDS.length) { out.push({ ...decor }); return; }
    for (const c of choices[i]) { decor[SLOT_IDS[i]] = c; walk(i + 1, decor); }
  };
  walk(0, {});
  return out;
}
let ALL = null;

/**
 * The best street score the budget allows (the elves' best): for each house, the best score at each
 * price; then the best way to share the budget between the houses.
 */
export function bestPossible(street) {
  ALL ??= allDecorations();
  const step = 5;
  const slots = Math.floor(street.budget / step);
  const perHouse = street.houses.map(([, request]) => {
    const best = new Array(slots + 1).fill(0); // best score spending at most i*step
    for (const decor of ALL) {
      const c = costOf(decor) / step;
      if (c > slots) continue;
      const { score } = scoreHouse(decor, request, street.fuse);
      if (score > best[c]) best[c] = score;
    }
    for (let i = 1; i <= slots; i++) best[i] = Math.max(best[i], best[i - 1]);
    return best;
  });
  // Share the budget: total of the house scores, best over every split.
  let total = new Array(slots + 1).fill(0);
  for (const best of perHouse) {
    const next = new Array(slots + 1).fill(0);
    for (let i = 0; i <= slots; i++) for (let j = 0; j <= i; j++) next[i] = Math.max(next[i], total[i - j] + best[j]);
    total = next;
  }
  return Math.round(total[slots] / street.houses.length);
}

/** Stars: against the best possible on that street. */
export function starsFor(score, best) {
  if (score >= best - 2) return 3;
  if (score >= best * 0.8) return 2;
  if (score >= best * 0.55) return 1;
  return 0;
}
