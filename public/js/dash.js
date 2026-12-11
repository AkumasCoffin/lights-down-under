// Summer Christmas Dash: an elf in boardies runs across hot Aussie rooftops to get the bulbs back to Santa.
// A platformer: run either way, jump, bump your head on presents and crackers, stomp possums, and dash.
import { setUpPage, readBest, saveBest, REDUCED, phoneMenu } from './games-common.js';
import { loadSounds, play, music, soundButtons } from './game-audio.js';

// ---------- Sounds (public/sounds/dash, made by scripts/make-sounds.js) ----------
// How loud each plays, and `vary`: a little random pitch so the ones heard a lot don't get samey.
const SOUNDS = {
  jump: { volume: 0.45, vary: 0.05 }, doubleJump: { volume: 0.5, vary: 0.04 }, dash: { volume: 0.45 },
  land: { volume: 0.3, vary: 0.1 }, bump: { volume: 0.55, vary: 0.06 }, bulb: { volume: 0.4, gap: 0.02 },
  present: { volume: 0.5, vary: 0.04 }, smash: { volume: 0.65, vary: 0.08 }, esky: { volume: 0.55, vary: 0.08 },
  stomp: { volume: 0.65, vary: 0.08 }, swoop: { volume: 0.45 }, hurt: { volume: 0.7 }, heartLost: { volume: 0.6 },
  bagDrop: { volume: 0.65 }, knockedOut: { volume: 0.6 }, vegemite: { volume: 0.55 }, treat: { volume: 0.5, vary: 0.06 },
  bagFound: { volume: 0.55 }, bagGot: { volume: 0.6 }, snag: { volume: 0.55 }, checkpoint: { volume: 0.5 },
  santaWaits: { volume: 0.45 }, win: { volume: 0.65 },
};
loadSounds(Object.fromEntries(Object.entries(SOUNDS).map(([name, s]) => [name, { url: `/sounds/dash/${name}.mp3`, ...s }])));
soundButtons(document.getElementById('sfxBtn'), document.getElementById('musicBtn'));
// Bulbs picked up close together climb in pitch, like a run of coins
let bulbRun = 0;
let bulbAt = -1;
function bulbSound() {
  bulbRun = time - bulbAt < 0.6 ? Math.min(bulbRun + 1, 10) : 0;
  bulbAt = time;
  play('bulb', { rate: 1 + bulbRun * 0.05 });
}

setUpPage();
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const stage = $('stage');
const TOUCH = matchMedia('(pointer: coarse)').matches;
const DEV = ['localhost', '127.0.0.1'].includes(location.hostname); // every level open while testing

// ---------- Tuning ----------
const H = 360; // the world is 360 units tall; its width follows the screen
const WALK = 185;
const DASH = 320;
const ACCEL = 1100;
const AIR_ACCEL = 750;
const FRICTION = 1300;
const JUMP = 500; // full jump about 108 high (held), a quick tap about 55
const G_UP = 1150; // rising with jump held
const G_DOWN = 2300; // falling, or rising after you let go
const COYOTE = 0.09; // a moment's grace to jump after running off a roof
const BUFFER = 0.12; // a jump pressed just before landing still counts
const EW = 8; // half the elf's width
const EH = 40; // the elf's height
const BLOCK = 28;
const BULB_COLOURS = ['#ff4d57', '#ffb547', '#3fd46a', '#5fb8ff', '#ff7bd5'];
const WALLS = ['#e9d8b8', '#c9d6e3', '#e6c3b3', '#cfe0c9', '#f0e2c0', '#d9cbe6'];

const rand = (a, b) => a + Math.random() * (b - a);
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- The levels ----------
// Roofs are [x, width, top]. Blocks hang `above` units over the roof: p present (bulb), m big present
// (five bulbs), c cracker box (one of Santa's goon bags; he needs all of them), v Vegemite (a speed and jump boost), g mango crate (three mangoes), e esky (smash it),
// u an empty box. Walk gaps are 110 or less; dash gaps 170 or less; steps up 45 or less.
const LEVELS = [
  {
    name: 'Shazza’s Street', dusk: 0, par: 70,
    blurb: 'Shazza’s bulbs have blown off the roof in the hot wind. Run along the rooftops, grab them, and get them back to Santa.',
    roofs: [[-100, 900, 260], [880, 500, 250], [1460, 600, 270], [2140, 420, 240], [2620, 700, 260], [3480, 560, 250], [4120, 480, 270], [4680, 700, 260]],
    items: [
      ['sign', 150, 'move'], ['row', 260, 30, 5], ['neighbour', 300], ['sign', 420, 'bump'], ['blocks', 470, 'pcp', 62, 'pup'],
      ['sign', 640, 'stomp'], ['possum', 700], ['arc', 760, 5, 150, 90],
      ['blocks', 1000, 'pgp', 62, 'eme'], ['aerial', 1150, 72], ['row', 1135, 104, 3], ['ibis', 1250], ['arc', 1350, 4, 130, 80],
      ['hoist', 1520], ['row', 1620, 30, 6], ['possum', 1850], ['blocks', 1900, 'mu', 62, 'pe'], ['arc', 2030, 5, 140, 90],
      ['blocks', 2200, 'pvp', 62], ['dish', 2390, 58], ['spider', 2480], ['arc', 2530, 4, 120, 80],
      ['row', 2660, 30, 4], ['sizzle', 2790], ['possum', 2950], ['neighbour', 3000], ['sign', 3110, 'dash'], ['stack', 3230, 'eee'], ['arc', 3290, 5, 190, 95],
      ['hoist', 3550], ['blocks', 3640, 'pup', 62, 'epe'], ['ibis', 3800], ['solar', 3870, 120], ['arc', 3990, 4, 140, 85],
      ['row', 4180, 30, 4], ['spider', 4300], ['blocks', 4400, 'pmp', 62], ['arc', 4560, 4, 140, 85],
      ['neighbour', 4760], ['possum', 4900], ['blocks', 4990, 'pup', 62, 'epe'], ['row', 5100, 30, 4], ['santa', 5250],
    ],
  },
  {
    name: 'Cul-de-sac Rooftops', dusk: 0.22, par: 95,
    blurb: 'Sprinklers are going full bore and the magpies are swooping. Watch the sprinklers and time your run.',
    roofs: [[-100, 700, 260], [680, 400, 230], [1160, 500, 260], [1780, 600, 250], [2460, 300, 220], [2840, 760, 250], [3690, 560, 260], [4330, 480, 240], [4970, 420, 250], [5470, 800, 260]],
    items: [
      ['blocks', 200, 'pp', 62, 'ep'], ['neighbour', 300], ['sprinkler', 420, 0], ['row', 480, 30, 3], ['arc', 560, 5, 150, 90],
      ['aerial', 760, 75], ['magpie', 900, 115, 80], ['arc', 1040, 4, 130, 85],
      ['blocks', 1220, 'pcpm', 62, 'epue'], ['neighbour', 1300], ['dropbear', 1450], ['sign', 1560, 'gap'], ['arc', 1610, 6, 190, 95],
      ['row', 1830, 30, 3], ['sprinkler', 1900, 1.2], ['hoist', 2060], ['stack', 2150, 'eeee'], ['row', 2200, 30, 2], ['possum', 2280], ['arc', 2330, 4, 130, 85],
      ['dish', 2520, 55], ['magpie', 2620, 110, 70], ['arc', 2720, 4, 120, 80],
      ['blocks', 2950, 'gvp', 62, 'pem'], ['ibis', 3080], ['row', 3200, 30, 4], ['sprinkler', 3480, 0.6], ['arc', 3560, 5, 160, 90],
      ['sizzle', 3780], ['spider', 3900], ['row', 4000, 30, 3], ['blocks', 4080, 'pup', 62], ['arc', 4210, 4, 130, 85],
      ['hoist', 4400], ['magpie', 4500, 110, 80], ['row', 4600, 30, 3], ['sign', 4700, 'gap'], ['arc', 4780, 6, 190, 95],
      ['sprinkler', 5100, 0.3], ['blocks', 5200, 'pmp', 62, 'eue'], ['arc', 5350, 4, 130, 85],
      ['possum', 5600], ['solar', 5680, 110], ['neighbour', 5820], ['ibis', 5950], ['row', 6020, 30, 3], ['santa', 6140],
    ],
  },
  {
    name: 'Main Street at Sunset', dusk: 0.48, par: 120,
    blurb: 'The shops on the main street, with wide gaps between them. Hold dash and run at the big ones.',
    roofs: [[-100, 600, 270], [590, 360, 230], [1060, 300, 190], [1460, 500, 250], [2080, 400, 250], [2560, 260, 210], [2900, 600, 260], [3620, 300, 230], [4000, 560, 260], [4680, 360, 220], [5160, 300, 190], [5580, 500, 250], [6180, 700, 260]],
    items: [
      ['neighbour', 200], ['blocks', 250, 'pmp', 62, 'eue'], ['possum', 400], ['arc', 470, 5, 150, 100],
      ['aerial', 680, 70], ['ibis', 800], ['sign', 860, 'gap'], ['arc', 900, 5, 180, 110],
      ['dish', 1120, 50], ['magpie', 1200, 105, 60], ['arc', 1330, 5, 150, 80],
      ['hoist', 1560], ['spider', 1680], ['blocks', 1740, 'epep', 62, 'pupu'], ['neighbour', 1800], ['arc', 1930, 6, 170, 90],
      ['sprinkler', 2150, 0.4], ['blocks', 2250, 'pvp', 62], ['row', 2350, 30, 3], ['arc', 2440, 4, 130, 85],
      ['blocks', 2600, 'c'], ['magpie', 2650, 120, 60], ['arc', 2790, 4, 120, 85],
      ['dropbear', 3050], ['stack', 3150, 'eeee'], ['row', 3220, 30, 3], ['sizzle', 3350], ['arc', 3470, 5, 160, 90],
      ['neighbour', 3690], ['possum', 3750], ['arc', 3890, 4, 120, 80],
      ['hoist', 4050], ['ibis', 4150], ['blocks', 4250, 'pmp', 62, 'ueu'], ['solar', 4250, 120], ['sprinkler', 4500, 1.5], ['arc', 4530, 5, 170, 95],
      ['row', 4740, 30, 4], ['magpie', 4900, 110, 80], ['arc', 5000, 5, 170, 100],
      ['blocks', 5200, 'g'], ['spider', 5300], ['arc', 5430, 5, 170, 90],
      ['possum', 5800], ['blocks', 5900, 'pup', 62, 'epe'], ['arc', 6050, 5, 150, 90],
      ['neighbour', 6250], ['sprinkler', 6350, 1], ['row', 6450, 30, 5], ['santa', 6750],
    ],
  },
  {
    name: 'Christmas Eve', dusk: 0.9, par: 140,
    blurb: 'The lights are all on and Santa’s nearly ready to go. Big gaps, lots of critters.',
    roofs: [[-100, 500, 260], [500, 330, 240], [920, 260, 200], [1300, 540, 250], [1940, 300, 220], [2380, 640, 260], [3120, 240, 220], [3500, 290, 190], [3900, 600, 250], [4620, 360, 230], [5100, 400, 250], [5620, 300, 210], [6040, 500, 250], [6640, 760, 260]],
    items: [
      ['blocks', 180, 'pmp', 62, 'eee'], ['neighbour', 250], ['possum', 330], ['arc', 380, 5, 140, 90],
      ['row', 560, 30, 3], ['ibis', 700], ['arc', 780, 5, 160, 110],
      ['magpie', 1050, 100, 50], ['arc', 1150, 5, 160, 90],
      ['dropbear', 1450], ['blocks', 1580, 'ep', 62, 'pe'], ['aerial', 1700, 75], ['sprinkler', 1800, 0], ['arc', 1810, 6, 170, 100],
      ['hoist', 1980], ['sign', 2040, 'gap'], ['magpie', 2150, 110, 60], ['arc', 2200, 6, 170, 100],
      ['ibis', 2500], ['blocks', 2600, 'gvp', 62, 'eme'], ['row', 2720, 30, 3], ['dropbear', 2850], ['arc', 2970, 6, 170, 100],
      ['dish', 3170, 55], ['spider', 3240], ['arc', 3330, 6, 170, 110],
      ['blocks', 3540, 'c'], ['magpie', 3650, 105, 50], ['arc', 3750, 6, 170, 100],
      ['sizzle', 3980], ['possum', 4050], ['neighbour', 4150], ['stack', 4250, 'eeee'], ['row', 4300, 30, 3], ['sprinkler', 4400, 1.1], ['arc', 4470, 6, 170, 100],
      ['hoist', 4680], ['spider', 4800], ['row', 4860, 30, 3], ['arc', 4950, 5, 170, 100],
      ['ibis', 5200], ['blocks', 5300, 'pmp', 62, 'epe'], ['arc', 5470, 5, 170, 100],
      ['magpie', 5750, 110, 60], ['arc', 5890, 5, 170, 100],
      ['hoist', 6100], ['possum', 6200], ['solar', 6300, 150], ['neighbour', 6400], ['arc', 6510, 5, 160, 100],
      ['row', 6700, 30, 4], ['sprinkler', 6800, 0.5], ['blocks', 6900, 'pup', 62, 'eue'], ['neighbour', 7000], ['santa', 7270],
    ],
  },
  {
    name: 'Caravan Park by the Beach', dusk: 0.35, par: 155,
    blurb: 'The caravan park’s packed for the holidays, and Santa’s lost two goon bags somewhere along the vans. Find both before you go to him.',
    roofs: [[-100, 700, 260], [690, 420, 240], [1210, 300, 210], [1630, 560, 250], [2280, 380, 230], [2810, 600, 260], [3510, 320, 220], [3950, 640, 250], [4680, 300, 210], [5120, 520, 250], [5740, 360, 230], [6220, 560, 260], [6880, 820, 250]],
    items: [
      ['sign', 150, 'bags2'], ['row', 220, 30, 3], ['neighbour', 300], ['possum', 400], ['blocks', 460, 'pmp', 62, 'eue'], ['arc', 560, 5, 170, 95],
      ['row', 740, 30, 3], ['ibis', 850], ['aerial', 960, 72], ['row', 945, 104, 3], ['arc', 1070, 5, 180, 100],
      ['magpie', 1300, 105, 50], ['dish', 1420, 55], ['arc', 1470, 5, 200, 100],
      ['dropbear', 1700], ['blocks', 1820, 'pcp', 62, 'eue'], ['row', 1950, 30, 3], ['sprinkler', 2100, 0.3], ['arc', 2150, 5, 170, 90],
      ['hoist', 2330], ['spider', 2450], ['row', 2500, 30, 2], ['sign', 2560, 'gap'], ['arc', 2620, 6, 230, 100],
      ['possum', 2950], ['blocks', 3050, 'pvp', 62, 'eme'], ['stack', 3180, 'eee'], ['sprinkler', 3300, 0.9], ['arc', 3370, 5, 180, 95],
      ['dish', 3580, 55], ['magpie', 3700, 105, 60], ['arc', 3790, 5, 200, 100],
      ['hoist', 3990], ['ibis', 4100], ['sizzle', 4250], ['neighbour', 4330], ['dropbear', 4450], ['arc', 4550, 5, 170, 90],
      ['row', 4720, 30, 3], ['magpie', 4830, 105, 50], ['arc', 4940, 6, 220, 100],
      ['possum', 5250], ['blocks', 5330, 'pcp', 62, 'epe'], ['row', 5450, 30, 3], ['sprinkler', 5590, 1.4], ['arc', 5600, 5, 180, 95],
      ['aerial', 5820, 72], ['spider', 5950], ['arc', 6060, 5, 200, 100],
      ['hoist', 6260], ['ibis', 6400], ['blocks', 6500, 'pmp', 62, 'ueu'], ['neighbour', 6600], ['sprinkler', 6740, 0.6], ['arc', 6740, 5, 180, 95],
      ['solar', 6950, 140], ['spider', 7100], ['row', 7200, 30, 4], ['magpie', 7450, 105, 50], ['santa', 7570],
    ],
  },
  {
    name: 'Town Centre at Midnight', dusk: 1, par: 175,
    blurb: 'Midnight on the main drag, and Santa’s lost THREE goon bags. The longest run of the lot, with big gaps and every critter in town.',
    roofs: [[-100, 600, 260], [600, 380, 230], [1100, 300, 200], [1510, 560, 250], [2210, 320, 220], [2630, 620, 260], [3380, 300, 210], [3800, 600, 250], [4540, 340, 220], [4990, 560, 260], [5680, 300, 200], [6100, 600, 250], [6840, 320, 220], [7270, 1100, 260]],
    items: [
      ['sign', 150, 'bags3'], ['row', 220, 30, 3], ['neighbour', 280], ['possum', 350], ['arc', 460, 5, 180, 100],
      ['aerial', 660, 72], ['ibis', 750], ['row', 820, 30, 3], ['arc', 940, 5, 200, 105],
      ['dish', 1150, 50], ['magpie', 1250, 105, 50], ['arc', 1360, 5, 190, 95],
      ['hoist', 1550], ['dropbear', 1600], ['blocks', 1700, 'pcp', 62, 'eue'], ['row', 1830, 30, 3], ['neighbour', 1900], ['sprinkler', 1990, 0.2], ['arc', 2030, 6, 220, 100],
      ['row', 2250, 30, 3], ['spider', 2370], ['arc', 2490, 5, 180, 95],
      ['possum', 2750], ['blocks', 2900, 'gvp', 62, 'eme'], ['ibis', 3100], ['stack', 3180, 'eee'], ['arc', 3210, 6, 210, 100],
      ['dish', 3440, 55], ['magpie', 3530, 105, 50], ['arc', 3640, 5, 200, 100],
      ['hoist', 3840], ['sprinkler', 3900, 0.7], ['blocks', 3950, 'pep', 62, 'ucu'], ['sizzle', 4130], ['dropbear', 4250], ['arc', 4360, 6, 220, 100],
      ['row', 4580, 30, 3], ['spider', 4700], ['arc', 4840, 5, 190, 95],
      ['hoist', 5030], ['possum', 5100], ['blocks', 5250, 'pvp', 62], ['row', 5370, 30, 2], ['sprinkler', 5450, 1.3], ['arc', 5510, 6, 210, 100],
      ['aerial', 5740, 72], ['magpie', 5830, 105, 50], ['arc', 5940, 5, 200, 100],
      ['hoist', 6140], ['ibis', 6200], ['blocks', 6380, 'pcp', 62, 'epe'], ['dropbear', 6560], ['neighbour', 6620], ['arc', 6660, 6, 220, 100],
      ['row', 6880, 30, 3], ['spider', 7000], ['arc', 7120, 5, 190, 95],
      ['hoist', 7320], ['spider', 7400], ['solar', 7480, 150], ['blocks', 7600, 'pmp', 62, 'eue'], ['sprinkler', 7750, 0.4], ['neighbour', 7900], ['row', 7950, 30, 4], ['magpie', 8100, 105, 50], ['santa', 8240],
    ],
  },
];

// Signposts on the roofs, worded for keys or for the on-screen buttons.
const SIGNS = {
  move: TOUCH ? 'Joystick to run. Jump, and Jump again in the air' : 'A/D or ←/→ to run. Space to jump, again in the air',
  bump: 'Bump the boxes! Santa’s goon bag is in one',
  stomp: 'Jump on critters, or get them from behind',
  dash: TOUCH ? 'Hold Dash to smash eskies' : 'Hold Shift to dash and smash eskies',
  bags2: 'Santa’s lost TWO goon bags this time',
  bags3: 'THREE goon bags to find! Strewth',
  gap: TOUCH ? 'Hold Dash to jump the big gaps' : 'Hold Shift to jump the big gaps',
};

// Things people and critters say
const NEIGHBOUR_LINES = ['Get off me roof, ya galah!', 'Oi! Mind me tiles!', 'Is that one of Santa’s elves?', 'Careful of the gutters, mate!', 'Strewth, he’s quick!', 'You right up there, mate?'];
const CRITTER_LINES = {
  possum: ['Hssss!', 'This is MY roof!', 'Go away, I’m sleepin’'],
  ibis: ['Oi, that’s my chip!', 'Got any snags?', 'Bin day’s Tuesday!'],
  magpie: ['SWOOP!', 'Me nest, mate!', 'Carol-carol-carol!'],
  spider: ['G’day!', 'Just hangin’ round', 'Don’t mind me!'],
  dropbear: ['GOTCHA!', 'Drop bear, mate!', 'Not a koala!'],
};

function build(def) {
  const L = {
    def, end: Math.max(...def.roofs.map(([x, w]) => x + w)),
    roofs: def.roofs.map(([x, w, top], i) => ({ x, w, top, y: top, h: 1000, style: i % 2, wall: WALLS[(i * 3 + def.name.length) % WALLS.length] })),
    blocks: [], bulbs: [], enemies: [], sprinklers: [], hoists: [], signs: [], santa: null, totalBulbs: 0,
    platforms: [], solar: [], sizzles: [], neighbours: [], nests: [], trees: [],
  };
  const topAt = (x) => (L.roofs.find((r) => x >= r.x && x <= r.x + r.w) || { top: H + 200 }).top;
  const bulb = (x, y, i) => { L.bulbs.push({ x, y, c: BULB_COLOURS[i % 5], taken: false, t: 0 }); L.totalBulbs++; };
  for (const [kind, x, a, b, c] of def.items) {
    const top = topAt(x);
    if (kind === 'row') for (let i = 0; i < b; i++) bulb(x + i * 26, top - a - 10, i);
    else if (kind === 'arc') {
      // n bulbs over `span`, peaking `c` above the roof: the shape of a jump
      for (let i = 0; i < a; i++) { const f = i / (a - 1); bulb(x + f * b, top - 18 - c * 4 * f * (1 - f), i); }
    } else if (kind === 'blocks') {
      // A row of blocks, and optionally a second layer above it with room to stand between
      const above = b ?? 62;
      const layers = [[a, above], [c || '', above + BLOCK * 4]]; // three blocks of room between the layers
      for (const [row, up] of layers) {
        [...row].forEach((ch, i) => {
          if (ch === ' ') return;
          L.blocks.push({ x: x + i * BLOCK, y: top - up - BLOCK, w: BLOCK, h: BLOCK, type: ch, hits: ch === 'm' ? 5 : ch === 'g' ? 3 : 1, bump: 0, broken: false });
          if (ch === 'p') L.totalBulbs += 1;
          if (ch === 'm') L.totalBulbs += 5;
        });
      }
    } else if (kind === 'stack') {
      [...a].forEach((ch, k) => L.blocks.push({ x, y: top - BLOCK * (k + 1), w: BLOCK, h: BLOCK, type: ch, hits: 1, bump: 0, broken: false, prize: k === 1 }));
    } else if (kind === 'possum') L.enemies.push({ type: 'possum', x, y: top, dir: -1, w: 28, h: 18, speed: 40 });
    else if (kind === 'ibis') L.enemies.push({ type: 'ibis', x, y: top, dir: -1, w: 22, h: 34, speed: 28, turnT: rand(1.5, 3), pause: 0 });
    else if (kind === 'magpie') {
      // A magpie with a nest box on a pole: it swoops at you when you come near
      L.enemies.push({ type: 'magpie', x, x0: x, y: top - a, baseY: top - a, range: b, dir: -1, w: 26, h: 16, speed: 70, cool: 1 });
      L.nests.push({ x, top });
    } else if (kind === 'spider') {
      // A huntsman on a thread from a gum branch: drops to the roof, waits, climbs back up
      L.enemies.push({ type: 'spider', x, y: top - 150, top, anchor: top - 196, dir: 0, w: 30, h: 22, phase: rand(0, 3.4) });
      L.trees.push({ x, top, kind: 'branch' });
    } else if (kind === 'dropbear') {
      L.enemies.push({ type: 'dropbear', x, y: top - 150, top, dir: -1, w: 24, h: 24, speed: 38, hiding: true, vy: 0 });
      L.trees.push({ x, top, kind: 'gum' });
    } else if (kind === 'aerial' || kind === 'dish') {
      // Something on the roof to stand on: jump up through it, land on top
      const w = kind === 'aerial' ? 44 : 36;
      L.platforms.push({ kind, x: x - w / 2, y: top - a, w, h: 6, top, oneWay: true });
    } else if (kind === 'solar') L.solar.push({ x, w: a, top });
    else if (kind === 'sizzle') L.sizzles.push({ x, top, snags: 2, refill: 0 });
    else if (kind === 'neighbour') L.neighbours.push({ x, top, said: false, t: 0, line: NEIGHBOUR_LINES[Math.floor(rand(0, NEIGHBOUR_LINES.length))] });
    else if (kind === 'sprinkler') L.sprinklers.push({ x, top, phase: a });
    else if (kind === 'hoist') L.hoists.push({ x, top, on: false });
    else if (kind === 'sign') L.signs.push({ x, top, text: SIGNS[a] });
    else if (kind === 'santa') L.santa = { x, top };
  }
  return L;
}

// ---------- State ----------
let W = 640;
let scale = 1;
function resize() {
  const r = canvas.getBoundingClientRect(); // on phones the game can sit inside a bigger stage
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  scale = canvas.height / H;
  W = canvas.width / scale;
  if (state !== 'running') draw();
}

let state = 'ready'; // ready | running | paused | won | over
let level = 0;
let L; let cam; let time; let elf; let pickups; let sparks; let pops; let trail; let shake;
let got; let score; let falls; let respawnAt; let winT; let dashWas;
let bagHome; let bagFound; let noBagT; let santaHasBag; let bagsNeeded; let banked;
const best = readBest('dash-levels', {});
const input = { left: false, right: false, jump: false, dash: false, stick: 0, touchJump: false, touchDash: false };

function setUp(i) {
  music(false);
  level = i;
  L = build(LEVELS[i]);
  cam = 0; time = 0; got = 0; score = 0; falls = 0; shake = 0; winT = 0; dashWas = false;
  bagHome = []; bagFound = new Set(); banked = new Set(); noBagT = -9; santaHasBag = false;
  bagsNeeded = L.blocks.filter((b) => b.type === 'c').length;
  respawnAt = { x: 80, y: L.roofs[0].top };
  elf = { x: 80, y: L.roofs[0].top, vx: 0, vy: 0, face: 1, onGround: true, since: 0, buf: 0, airJumps: 1, flip: 0, bags: [], hearts: 0, heartsT: 0, vegemite: 0, invuln: 0, dying: 0, runT: 0, trailT: 0, dustT: 0 };
  pickups = []; sparks = []; pops = []; trail = [];
  renderLevels();
  updateHud();
}

// ---------- Collisions ----------
const solids = () => [...L.roofs, ...L.blocks.filter((b) => !b.broken), ...L.platforms];
const hit = (a, s) => a.x1 < s.x + s.w && a.x2 > s.x && a.y1 < s.y + s.h && a.y2 > s.y;
const elfBox = () => ({ x1: elf.x - EW, x2: elf.x + EW, y1: elf.y - EH, y2: elf.y });
const near = (s) => s.x < elf.x + 400 && s.x + s.w > elf.x - 400;

function moveElf(dt, dashing) {
  // Across
  elf.x += elf.vx * dt;
  for (const s of solids()) {
    if (s.oneWay || !near(s) || !hit({ ...elfBox(), y2: elf.y - 0.5 }, s)) continue;
    if (s.type === 'e' && dashing && Math.abs(elf.vx) > WALK + 20) { smash(s); continue; } // dash straight through eskies
    if (elf.vx > 0) elf.x = s.x - EW - 0.01; else if (elf.vx < 0) elf.x = s.x + s.w + EW + 0.01;
    elf.vx = 0;
  }
  elf.x = clamp(elf.x, 12, L.end - 12);
  // Up and down
  const prevY = elf.y;
  elf.y += elf.vy * dt;
  elf.onGround = false;
  const heads = [];
  const touching = solids().filter((s) => near(s) && hit(elfBox(), s)); // all of them first, so a join gets both
  const falling = elf.vy > 0;
  const rising = elf.vy < 0;
  let stoodOn = null;
  const slammed = [];
  for (const s of touching) {
    // Only land on what you were above, and only bump what you were below; anything else you're
    // just brushing the side of
    if (falling && prevY <= s.y + 0.5) {
      if (elf.slam && s.type) { slammed.push(s); continue; }
      elf.y = Math.min(elf.y, s.y); elf.vy = 0; elf.onGround = true;
      (stoodOn ||= []).push(s);
    }
    else if (rising && !s.oneWay && prevY - EH >= s.y + s.h - 0.5) {
      // Head first into it. Under the join between two blocks, you get both.
      const overlap = Math.min(elf.x + EW, s.x + s.w) - Math.max(elf.x - EW, s.x);
      if (s.type && overlap >= 3) heads.push(s);
      elf.y = Math.max(elf.y, s.y + s.h + EH);
      elf.vy = 40;
    }
  }
  const hard = elf.doubleJumped; // a double jump hits hard enough to break things
  for (const s of heads) bump(s, hard);
  if (hard && heads.length && elf.slam) {
    // Double jumped from the bottom layer into the top one: both go at once
    for (const s of elf.standingOn || []) if (!s.broken) bump(s, true);
    elf.slam = false;
    shake = REDUCED ? 0 : 4;
  }
  if (slammed.length && !elf.onGround) {
    // Down through them: they break, and you bounce a little
    for (const s of slammed) bump(s, true);
    elf.vy = -240;
    shake = REDUCED ? 0 : 4;
    elf.slam = false;
  }
  if (elf.onGround) { elf.doubleJumped = false; elf.slam = false; }
  // Remember the blocks you're standing on, so a double jump can kick them away
  if (stoodOn) elf.standingOn = stoodOn.filter((s) => s.type);
}

// ---------- Bumping things ----------
function collect(points) { got++; score += points; }
function popBulb(b) {
  sparks.push({ x: b.x + BLOCK / 2, y: b.y - 6, vx: 0, vy: -260, life: 0.5, c: BULB_COLOURS[Math.floor(Math.random() * 5)], bulb: true });
  collect(10);
}

function bump(b, hard = false) {
  b.bump = 0.15;
  play(b.type === 'c' ? 'bagFound' : 'pmvg'.includes(b.type) ? 'present' : 'bump');
  if (hard && b.type === 'm') { while (b.hits-- > 1) popBulb(b); } // the whole big present at once
  // Anything standing on it gets knocked off
  for (const e of L.enemies) if (!e.dead && Math.abs(e.y - b.y) < 3 && Math.abs(e.x - (b.x + BLOCK / 2)) < BLOCK) defeat(e);
  if (b.type === 'p') { popBulb(b); b.type = 'u'; }
  else if (b.type === 'm') { popBulb(b); if (--b.hits <= 0) b.type = 'u'; }
  else if (b.type === 'c') {
    // Santa's goon bag was stashed in here. It goes back to this spot if you lose it.
    const id = bagHome.length;
    bagHome.push({ x: b.x + BLOCK / 2, y: b.y });
    pickups.push({ type: 'bag', id, x: b.x + BLOCK / 2, y: b.y, vx: 0, vy: 0, rise: 0.45, from: b.y });
    pops.push({ x: b.x + BLOCK / 2, y: b.y - 12, text: 'Santa’s goon bag!', t: 0 });
    b.type = 'u';
  } else if (b.type === 'v') {
    pickups.push({ type: 'vegemite', x: b.x + BLOCK / 2, y: b.y, vx: 0, vy: 0, rise: 0.45, from: b.y });
    b.type = 'u';
  } else if (b.type === 'g') {
    const n = hard ? b.hits : 1;
    for (let k = 0; k < n; k++) pickups.push({ type: 'mango', x: b.x + BLOCK / 2 + (k - (n - 1) / 2) * 10, y: b.y, vx: 0, vy: 0, rise: 0.3, from: b.y, spread: (k - (n - 1) / 2) * 50 });
    b.hits -= n;
    if (b.hits <= 0) b.type = 'u';
  } else if (b.type === 'e') { smash(b); return; }
  if (hard && (b.type === 'u' || b.type === 'e')) smash(b); // empty boxes break on a double jump too
}

function smash(b) {
  if (b.broken) return;
  b.broken = true;
  play(b.type === 'e' ? 'esky' : 'smash');
  // The eskies stacked on top come down with it
  for (const o of L.blocks) if (o.type === 'e' && b.type === 'e' && !o.broken && Math.abs(o.x - b.x) < 1 && Math.abs(o.y + BLOCK - b.y) < 1) smash(o);
  score += 10;
  shake = REDUCED ? 0 : 3;
  for (let i = 0; i < 14; i++) {
    sparks.push({ x: b.x + rand(0, BLOCK), y: b.y + rand(0, BLOCK), vx: rand(-160, 160), vy: rand(-280, -60), life: 0.7, c: b.type === 'e' ? (i % 3 ? '#cfeaff' : '#2f7fd0') : (i % 2 ? '#b98a55' : '#d9b27a'), size: rand(3, 6) });
  }
  if (b.prize) pickups.push({ type: 'icy', x: b.x + BLOCK / 2, y: b.y + BLOCK, vx: 0, vy: -220, rise: 0 });
}

function defeat(e) {
  e.dead = true;
  play('stomp');
  e.vy = -240;
  e.vx = (e.x > elf.x ? 1 : -1) * 90;
  score += 100;
  pops.push({ x: e.x, y: e.y - e.h - 6, text: '+100', t: 0 });
}

function hurt() {
  if (elf.invuln > 0 || elf.dying) return;
  if (elf.hearts > 0) {
    // A snag from the sizzle soaks up a hit
    elf.hearts--;
    elf.invuln = 1.6;
    play('heartLost');
    pops.push({ x: elf.x, y: elf.y - 64, text: 'Lost a heart!', t: 0 });
    return;
  }
  if (elf.bags.length) {
    // Drop a bag (it bounces off; go and grab it again) instead of getting knocked out
    const id = elf.bags.pop();
    elf.invuln = 1.6;
    play('bagDrop');
    pickups.push({ type: 'bag', id, x: elf.x, y: elf.y - 30, vx: -elf.face * 90, vy: -260, rise: 0, wait: 0.8 });
    pops.push({ x: elf.x, y: elf.y - 64, text: 'Dropped the goon bag!', t: 0 });
    return;
  }
  elf.dying = 0.001;
  play('hurt');
  elf.vy = -420;
  elf.vx = 0;
}

function respawn() {
  falls++;
  elf.x = respawnAt.x; elf.y = respawnAt.y; elf.vx = 0; elf.vy = 0;
  // Lost it with you? It's back where you found it.
  // Bags you've had through a checkpoint stay with you; any others go back where you found them
  for (const id of elf.bags) if (!banked.has(id)) pickups.push({ type: 'bag', id, x: bagHome[id].x, y: bagHome[id].y, vx: 0, vy: 0, rise: 0 });
  elf.dying = 0; elf.bags = elf.bags.filter((id) => banked.has(id)); elf.invuln = 1.5; elf.hearts = 0; elf.vegemite = 0;
  trail = [];
}

// ---------- Controls ----------
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'jump', ArrowUp: 'jump', KeyW: 'jump', ShiftLeft: 'dash', ShiftRight: 'dash' };
function pressJump() {
  if (state !== 'running' || elf.dying) return;
  // Already in the air (past the moment's grace): use the double jump, once, with a little flip
  if (!elf.onGround && elf.since >= COYOTE && elf.airJumps > 0) {
    elf.airJumps = 0;
    elf.doubleJumped = true;
    // A bit higher than the first jump, and about as high whenever you press it (early on the way up,
    // or at the top), so the top layer of blocks is always in reach from the roof
    elf.vy = elf.vy < 0 ? Math.min(-JUMP * 1.05, elf.vy - 200) : -JUMP * 1.05;
    // Took off from blocks? Then they break when you come back down on them. (Not when you
    // double jump up from the roof to climb onto them.)
    elf.slam = (elf.standingOn || []).some((b) => !b.broken && b.y >= elf.y && b.y - elf.y <= 130);
    elf.flip = 0.35;
    play('doubleJump');
    for (let i = 0; i < 8; i++) sparks.push({ x: elf.x + rand(-10, 10), y: elf.y - 2, vx: rand(-70, 70), vy: rand(10, 60), life: 0.35, c: '#ffffff' });
    return;
  }
  elf.buf = BUFFER;
}
addEventListener('keydown', (e) => {
  if (e.target.closest?.('dialog, input, textarea')) return; // typing in the leaderboard dialog
  const k = KEYS[e.code];
  if (state === 'running' && k) {
    e.preventDefault();
    if (k === 'jump' && !e.repeat && !input.jump) pressJump();
    input[k] = true;
  } else if ((state === 'ready' || state === 'over') && (e.code === 'Space' || e.code === 'Enter') && !e.target.closest('button, a, input')) {
    e.preventDefault(); start();
  }
  if ((e.code === 'KeyP' || e.code === 'Escape') && state === 'running') pause();
});
addEventListener('keyup', (e) => { const k = KEYS[e.code]; if (k) input[k] = false; });
addEventListener('blur', () => { input.left = input.right = input.jump = input.dash = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'running') pause(); });
addEventListener('ldu-dialog-open', () => { if (state === 'running') pause(); });

// Touch: a joystick on the left, Jump and Dash on the right.
const stick = $('stick');
const knob = $('knob');
let stickId = null;
function moveStick(e) {
  const r = stick.getBoundingClientRect();
  const dx = clamp(e.clientX - (r.left + r.width / 2), -34, 34);
  knob.style.transform = `translateX(${dx}px)`;
  input.stick = dx > 10 ? 1 : dx < -10 ? -1 : 0;
}
function endStick(e) {
  if (e.pointerId !== stickId) return;
  stickId = null; input.stick = 0; knob.style.transform = '';
}
stick.addEventListener('pointerdown', (e) => {
  e.preventDefault(); stickId = e.pointerId;
  try { stick.setPointerCapture(e.pointerId); } catch { /* fine without */ }
  moveStick(e);
});
stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
stick.addEventListener('pointerup', endStick);
stick.addEventListener('pointercancel', endStick);
function holdButton(btn, key, onPress) {
  let id = null;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault(); id = e.pointerId; input[key] = true; onPress?.();
    try { btn.setPointerCapture(e.pointerId); } catch { /* fine without */ }
  });
  const up = (e) => { if (e.pointerId === id) { id = null; input[key] = false; } };
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
}
holdButton($('jumpBtn'), 'touchJump', pressJump);
holdButton($('dashBtn'), 'touchDash');
stage.addEventListener('contextmenu', (e) => e.preventDefault());

$('startBtn').addEventListener('click', start);
$('againBtn').addEventListener('click', () => { setUp(level); start(); });
$('nextBtn').addEventListener('click', () => { setUp(level + 1); showStart(); });
$('pauseBtn').addEventListener('click', () => (state === 'running' ? pause() : state === 'paused' ? resume() : null));
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', () => { setUp(level); start(); });

const unlocked = (i) => DEV || i === 0 || i in best || (best[i - 1]?.stars || 0) > 0;
// Phones: the game fills the screen, and the levels are in a menu
phoneMenu({ onOpen: () => { if (state === 'running') pause(); } });

function renderLevels() {
  $('levels').replaceChildren(...LEVELS.map((lv, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `level-btn${i === level ? ' is-current' : ''}`;
    b.disabled = !unlocked(i);
    const s = best[i]?.stars || 0;
    b.innerHTML = `<span class="level-num">${lv.name}</span><span class="level-stars" aria-label="${s} of 3 stars">${'★'.repeat(s)}${'☆'.repeat(3 - s)}</span>`;
    b.addEventListener('click', () => { if (!unlocked(i)) return; setUp(i); showStart(); });
    return b;
  }));
  // When the levels are a row you swipe along, keep the current one in view
  const nav = $('levels'); const cur = nav.querySelector('.is-current');
  if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
}

function showStart() {
  state = 'ready';
  $('pad').hidden = true;
  for (const id of ['overPanel', 'pausePanel']) $(id).hidden = true;
  $('startTitle').textContent = LEVELS[level].name;
  $('startBlurb').textContent = LEVELS[level].blurb;
  $('startPanel').hidden = false;
  draw();
}
function start() {
  if (state === 'over' || time > 0) setUp(level);
  state = 'running';
  for (const id of ['startPanel', 'overPanel', 'pausePanel']) $(id).hidden = true;
  $('pad').hidden = false;
  last = null;
  music(true);
  requestAnimationFrame(loop);
}
function pause() { music(false); state = 'paused'; $('pad').hidden = true; $('pausePanel').hidden = false; $('resumeBtn').focus(); }
function resume() { if (state !== 'paused') return; music(true); state = 'running'; $('pad').hidden = false; $('pausePanel').hidden = true; last = null; requestAnimationFrame(loop); }

const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function finish() {
  state = 'over';
  music(false);
  $('pad').hidden = true;
  const def = LEVELS[level];
  const need = Math.ceil(L.totalBulbs * 0.75);
  const bulbsOk = got >= need;
  const fast = time <= def.par;
  const stars = 1 + (bulbsOk ? 1 : 0) + (fast ? 1 : 0);
  score += Math.max(0, Math.round((def.par - time) * 10));
  const prev = best[level] || {};
  best[level] = { stars: Math.max(stars, prev.stars || 0), score: Math.max(score, prev.score || 0), time: Math.min(time, prev.time ?? Infinity) };
  saveBest('dash-levels', best);
  renderLevels();
  $('overStars').innerHTML = [0, 1, 2].map((i) => `<span class="${i < stars ? 'is-on' : ''}">★</span>`).join('');
  $('overTitle').textContent = stars === 3 ? 'Bonza! Santa’s stoked.' : stars === 2 ? 'Good on ya!' : 'Made it to Santa!';
  $('overDetail').innerHTML = `Bulbs: <strong>${got} of ${L.totalBulbs}</strong>${bulbsOk ? ' ★' : ` (${need} for a star)`}<br>`
    + `Time: <strong>${clock(time)}</strong>${fast ? ' ★' : ` (under ${clock(def.par)} for a star)`}<br>Score: <strong>${score.toLocaleString('en-AU')}</strong>`;
  $('overBest').textContent = prev.score ? `Your best here: ${best[level].score.toLocaleString('en-AU')}` : '';
  const next = level + 1 < LEVELS.length;
  $('nextBtn').hidden = !next;
  draw();
  $('overPanel').hidden = false;
  (next ? $('nextBtn') : $('againBtn')).focus();
}

function updateHud() {
  const s = score.toLocaleString('en-AU');
  if ($('score').textContent !== s) $('score').textContent = s;
  const b = `${got}/${L.totalBulbs}`;
  if ($('bulbs').textContent !== b) $('bulbs').textContent = b;
  const c = clock(time);
  if ($('time').textContent !== c) $('time').textContent = c;
  const have = santaHasBag ? bagsNeeded : elf?.bags.length || 0;
  const g = bagsNeeded > 1 ? `${have}/${bagsNeeded}` : have ? 'Got bag' : 'No bag';
  if ($('bag').textContent !== g) $('bag').textContent = g;
  const hearts = elf?.hearts || 0;
  $('heartsPill').hidden = !hearts;
  const ht = `${'♥'.repeat(hearts)} ${Math.ceil(elf?.heartsT || 0)}s`;
  if (hearts && $('hearts').textContent !== ht) $('hearts').textContent = ht;
}

// ---------- The game loop ----------
let last = null;
function loop(now) {
  if (state !== 'running' && state !== 'won') return;
  const dt = last === null ? 0 : Math.min(1 / 30, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  if (state === 'running' || state === 'won') requestAnimationFrame(loop);
}

function update(dt) {
  if (state === 'won') {
    winT += dt;
    if (Math.random() < 0.6) sparks.push({ x: L.santa.x + rand(-70, 70), y: L.santa.top - 140, vx: rand(-40, 40), vy: rand(0, 60), life: 1.2, c: BULB_COLOURS[Math.floor(rand(0, 5))] });
    stepSparks(dt);
    for (const p of pops) p.t += dt;
    if (winT > 1.8) finish();
    return;
  }
  time += dt;
  const dir = clamp((input.right ? 1 : 0) - (input.left ? 1 : 0) + input.stick, -1, 1);
  const dashHeld = input.dash || input.touchDash;
  const jumpHeld = input.jump || input.touchJump;
  const dashing = dashHeld && dir !== 0 && !elf.dying;

  if (elf.dying) {
    // Knocked out: up, then down off the screen, then back at the last Hills Hoist
    elf.dying += dt;
    elf.vy += G_DOWN * 0.6 * dt;
    elf.y += elf.vy * dt;
    if (elf.dying > 1.3) respawn();
  } else {
    // Running. Vegemite puts a spring in your step; solar panels are slippery.
    const boost = elf.vegemite > 0 ? 1.3 : 1;
    const slip = elf.onGround && L.solar.some((s) => elf.x > s.x && elf.x < s.x + s.w && Math.abs(elf.y - s.top) < 1);
    const max = (dashing ? DASH : WALK) * boost;
    if (dir) {
      const acc = (elf.onGround ? ACCEL : AIR_ACCEL) * (Math.sign(elf.vx) === -dir ? (slip ? 0.5 : 1.8) : 1) * (dashing ? 1.4 : 1) * (slip ? 0.45 : 1) * boost;
      const before = Math.abs(elf.vx);
      elf.vx += dir * acc * dt;
      // Never faster than the top speed; easing back down to it after letting go of dash
      if (Math.abs(elf.vx) > max) elf.vx = Math.sign(elf.vx) * Math.max(max, Math.min(Math.abs(elf.vx), before) - FRICTION * dt);
      elf.face = dir;
    } else {
      const f = (elf.onGround ? (slip ? FRICTION * 0.1 : FRICTION) : 300) * dt;
      if (slip && Math.abs(elf.vx) > 40 && Math.random() < 0.4) sparks.push({ x: elf.x, y: elf.y - 1, vx: rand(-20, 20), vy: rand(-30, -5), life: 0.3, c: '#cfe8ff' });
      elf.vx = Math.abs(elf.vx) <= f ? 0 : elf.vx - Math.sign(elf.vx) * f;
    }
    // Jumping: a little higher when you're going fast
    elf.since = elf.onGround ? 0 : elf.since + dt;
    if (elf.onGround) elf.airJumps = 1;
    if (elf.flip > 0) elf.flip -= dt;
    if (elf.buf > 0) {
      elf.buf -= dt;
      if (elf.since < COYOTE) { elf.vy = -(JUMP * (elf.vegemite > 0 ? 1.15 : 1) + Math.abs(elf.vx) * 0.12); elf.buf = 0; elf.since = COYOTE; elf.onGround = false; play('jump'); }
    }
    // Holding jump floats you higher; a double jump always goes its full height, tapped or held
    elf.vy += (elf.vy < 0 && (jumpHeld || elf.doubleJumped) ? G_UP : G_DOWN) * dt;
    elf.vy = Math.min(elf.vy, 720);
    const wasUp = !elf.onGround;
    const fallSpeed = elf.vy;
    moveElf(dt, dashing);
    if (wasUp && elf.onGround && fallSpeed > 420) play('land', { volume: Math.min(1, fallSpeed / 700) });
    if (elf.y > H + 60) { play('knockedOut'); respawn(); return; }
    elf.runT += Math.abs(elf.vx) * dt;
    if (elf.invuln > 0) elf.invuln -= dt;
    if (elf.vegemite > 0) {
      elf.vegemite -= dt;
      if (Math.random() < 0.5) sparks.push({ x: elf.x + rand(-10, 10), y: elf.y - rand(5, 45), vx: rand(-20, 20), vy: rand(-60, -20), life: 0.4, c: '#ffcf5a' });
    }
    if (elf.hearts > 0 && (elf.heartsT -= dt) <= 0) { elf.hearts = 0; pops.push({ x: elf.x, y: elf.y - 64, text: 'Snag’s worn off', t: 0 }); }

    // The dash: a burst of dust as it kicks in, then afterimages and dust while it lasts
    const fast = dashing && Math.abs(elf.vx) > WALK + 10;
    if (fast && !dashWas) {
      play('dash');
      for (let i = 0; i < 8; i++) sparks.push({ x: elf.x - elf.face * 6, y: elf.y - rand(4, 30), vx: -elf.face * rand(60, 160), vy: rand(-40, 40), life: 0.35, c: '#fff6d8' });
    }
    dashWas = fast;
    elf.trailT -= dt;
    if (fast && elf.trailT <= 0) { trail.push({ x: elf.x, y: elf.y, face: elf.face, t: 0 }); elf.trailT = 0.035; }
    elf.dustT -= dt;
    if (fast && elf.onGround && elf.dustT <= 0) {
      sparks.push({ x: elf.x - elf.face * 8, y: elf.y - 2, vx: -elf.face * rand(30, 90), vy: rand(-50, -10), life: 0.4, c: '#efe2c8', size: rand(3, 6) });
      elf.dustT = 0.05;
    }
  }
  for (const t of trail) t.t += dt;
  trail = trail.filter((t) => t.t < 0.22);

  const box = elfBox();
  // Bulbs
  for (const b of L.bulbs) {
    if (b.taken) { b.t += dt; continue; }
    if (!elf.dying && hit(box, { x: b.x - 7, y: b.y - 9, w: 14, h: 18 })) {
      b.taken = true; collect(10); bulbSound();
      for (let i = 0; i < 6; i++) sparks.push({ x: b.x, y: b.y, vx: rand(-90, 90), vy: rand(-140, -20), life: 0.5, c: b.c });
    }
  }
  // Blocks spring back after a bump
  for (const b of L.blocks) if (b.bump > 0) b.bump -= dt;

  // Critters
  for (const e of L.enemies) {
    if (e.dead) { e.vy += G_DOWN * 0.5 * dt; e.y += e.vy * dt; e.x += e.vx * dt; continue; }
    if (Math.abs(e.x - elf.x) > W + 200) continue; // asleep until you get close
    // Something to say when you're close
    e.sayT = (e.sayT || 0) - dt;
    if (e.say) e.say.t += dt;
    if (e.sayT <= 0 && Math.abs(e.x - elf.x) < 170 && Math.random() < dt * 0.8) {
      const lines = CRITTER_LINES[e.type];
      e.say = { text: lines[Math.floor(rand(0, lines.length))], t: 0 };
      e.sayT = rand(4, 7);
    }
    if (e.type === 'magpie') {
      if (e.windup > 0) {
        // Hovering and flapping hard before the dive: your chance to jump up and get it
        e.windup -= dt;
        e.y = e.baseY + Math.sin(time * 40) * 2;
        if (e.windup <= 0) { e.swoop = { u: 0, x0: e.x, tx: elf.x, ty: elf.y - 26 }; play('swoop'); }
      } else if (e.swoop) {
        // Diving down at where you were, then back up the other side
        const s = e.swoop;
        s.u += dt / 1.3;
        const u = Math.min(1, s.u);
        e.x = s.x0 + (s.tx - s.x0) * 2 * u;
        e.y = e.baseY + (s.ty - e.baseY) * Math.sin(Math.PI * u);
        e.dir = Math.sign(s.tx - s.x0) || 1;
        if (u >= 1) { e.swoop = null; e.cool = 2.4; e.x0 = Math.max(e.x0 - e.range, Math.min(e.x0 + e.range, e.x)); }
      } else {
        e.x += e.dir * e.speed * dt;
        if (Math.abs(e.x - e.x0) > e.range) e.dir = Math.sign(e.x0 - e.x);
        e.y = e.baseY + Math.sin(time * 3 + e.x0) * 8;
        e.cool -= dt;
        if (e.cool <= 0 && !elf.dying && Math.abs(elf.x - e.x) < 150 && elf.y > e.y) {
          e.windup = 0.6;
          e.say = { text: 'SWOOP!', t: 0 }; e.sayT = 3;
        }
      }
    } else if (e.type === 'spider') {
      // Up (wait) - drop - down (wait) - climb, over and over
      const c = (time + e.phase) % 3.4;
      const low = e.top; const high = e.top - 150;
      e.y = c < 1.2 ? high : c < 1.6 ? high + (low - high) * ((c - 1.2) / 0.4) ** 2 : c < 2.8 ? low : low + (high - low) * ((c - 2.8) / 0.6);
    } else if (e.type === 'dropbear' && e.hiding) {
      // Up in the gum tree until you're right underneath
      if (!elf.dying && Math.abs(elf.x - e.x) < 34) { e.hiding = false; e.falling = true; e.say = { text: 'GOTCHA!', t: 0 }; e.sayT = 4; }
      else continue;
    } else if (e.type === 'dropbear' && e.falling) {
      e.vy += G_DOWN * 0.7 * dt; e.y += e.vy * dt;
      if (e.y >= e.top) { e.y = e.top; e.falling = false; e.dir = elf.x < e.x ? -1 : 1; shake = REDUCED ? 0 : 3; }
    } else {
      if (e.type === 'ibis') {
        // A bin chicken: potters along, stops, and looks the other way
        if (e.pause > 0) { e.pause -= dt; if (e.pause <= 0) e.dir *= -1; } else if ((e.turnT -= dt) <= 0) { e.pause = 0.7; e.turnT = rand(1.8, 3.4); }
      }
      if (!(e.pause > 0)) {
        const nx = e.x + e.dir * e.speed * dt;
        const front = nx + e.dir * (e.w / 2 + 2);
        const ground = L.roofs.find((r) => front >= r.x && front <= r.x + r.w);
        const wall = L.blocks.some((b) => !b.broken && front > b.x && front < b.x + b.w && e.y - 4 > b.y && e.y - 4 < b.y + b.h);
        if (!ground || Math.abs(ground.top - e.y) > 2 || wall) e.dir *= -1; else e.x = nx;
      }
    }
    if (elf.dying) continue;
    const eb = { x: e.x - e.w / 2, y: e.y - e.h, w: e.w, h: e.h };
    if (!hit(box, eb)) continue;
    if (e.falling) { hurt(); continue; } // a drop bear landing on you
    if (e.type === 'magpie' && elf.vy < 0 && elf.y - EH > e.y - e.h - 4) {
      defeat(e); // jumped up into it from underneath
    } else if (elf.vy > 0 && elf.y - elf.vy * dt <= eb.y + 8) {
      defeat(e); // stomped
      elf.vy = -(jumpHeld ? JUMP * 0.9 : 330);
    } else if ((elf.x - e.x) * e.dir < 0) defeat(e); // got them from behind
    else hurt();
  }
  L.enemies = L.enemies.filter((e) => !e.dead || e.y < H + 100);

  // Sprinklers
  for (const s of L.sprinklers) {
    s.on = (time + s.phase) % 2.4 < 1.15;
    if (s.on && hit(box, { x: s.x - 22, y: s.top - 52, w: 44, h: 46 })) hurt();
  }

  // Sausage sizzle: grab a snag in bread for an extra heart (they wear off)
  for (const z of L.sizzles) {
    if (z.snags < 2 && (z.refill -= dt) <= 0) { z.snags++; z.refill = 12; }
    if (z.cool > 0) { z.cool -= dt; continue; } // one snag at a time
    if (z.snags > 0 && !elf.dying && Math.abs(elf.x - z.x) < 24 && Math.abs(elf.y - z.top) < 30 && elf.hearts < 3) {
      z.snags--; z.refill = 12; z.cool = 2;
      elf.hearts = Math.min(3, elf.hearts + 1); elf.heartsT = 30;
      play('snag');
      score += 30;
      pops.push({ x: z.x, y: z.top - 60, text: 'Snag in bread! +1 heart', t: 0 });
    }
  }
  // Neighbours lean out of the window when you run across their roof
  for (const n of L.neighbours) {
    if (n.t > 0) n.t += dt;
    if (!n.said && Math.abs(elf.x - n.x) < 120 && Math.abs(elf.y - n.top) < 60) { n.said = true; n.t = 0.001; }
  }

  // Things that popped out
  for (const p of pickups) {
    if (p.rise > 0) {
      p.rise -= dt;
      p.y = p.from - BLOCK * (1 - Math.max(0, p.rise) / 0.45);
      if (p.rise <= 0) { p.vx = p.type === 'mango' ? (p.spread || 0) * 0.6 + rand(-15, 15) : 0; p.vy = p.type === 'mango' ? -200 : 0; }
    } else {
      p.vy += G_DOWN * 0.5 * dt;
      p.x += p.vx * dt;
      for (const s of solids()) {
        if (Math.abs(s.x - p.x) > 1200) continue;
        if (!s.oneWay && hit({ x1: p.x - 8, x2: p.x + 8, y1: p.y - 14, y2: p.y - 0.5 }, s)) { p.vx = -p.vx; p.x += p.vx * dt * 2; }
      }
      p.y += p.vy * dt;
      for (const s of solids()) {
        if (Math.abs(s.x - p.x) > 1200) continue;
        if (p.vy > 0 && hit({ x1: p.x - 8, x2: p.x + 8, y1: p.y - 14, y2: p.y }, s)) {
          p.y = s.y;
          // Mangoes bounce a couple of times, smaller each time, then stop where they are
          p.bounces = (p.bounces || 0) + 1;
          p.vy = p.type === 'mango' && p.bounces < 3 ? -200 / p.bounces : 0;
          p.vx = p.type === 'mango' && p.bounces < 3 ? p.vx * 0.5 : 0;
        }
      }
    }
    if (p.wait > 0) p.wait -= dt;
    if (!elf.dying && p.rise <= 0 && !(p.wait > 0) && hit(box, { x: p.x - 9, y: p.y - 16, w: 18, h: 16 })) {
      p.gone = true;
      play(p.type === 'vegemite' ? 'vegemite' : p.type === 'bag' ? 'bagGot' : 'treat');
      if (p.type === 'vegemite') { elf.vegemite = 8; score += 50; pops.push({ x: p.x, y: p.y - 24, text: 'Vegemite! Happy little legs', t: 0 }); }
      else if (p.type === 'bag') {
        elf.bags.push(p.id);
        if (!bagFound.has(p.id)) score += 200;
        bagFound.add(p.id);
        pops.push({ x: p.x, y: p.y - 24, text: bagsNeeded > 1 ? `Goon bag ${elf.bags.length} of ${bagsNeeded}!` : 'Got Santa’s goon bag!', t: 0 });
      }
      else { score += 50; pops.push({ x: p.x, y: p.y - 24, text: p.type === 'mango' ? 'Mango! +50' : 'Icy pole! +50', t: 0 }); }
    }
    if (p.y > H + 60) {
      p.gone = true;
      if (p.type === 'bag') {
        // Fell off: back to its box, or to the checkpoint if you'd already got it that far
        const to = banked.has(p.id) ? { x: respawnAt.x + 30, y: respawnAt.y } : bagHome[p.id];
        pickups.push({ type: 'bag', id: p.id, x: to.x, y: to.y, vx: 0, vy: 0, rise: 0 });
      }
    }
  }
  pickups = pickups.filter((p) => !p.gone);

  // Hills Hoists: the last one you touched is where you come back to
  for (const h of L.hoists) {
    if (Math.abs(elf.x - h.x) >= 20 || elf.dying) continue;
    // Bags you bring through a checkpoint are yours to keep, even if you get knocked out after it
    const fresh = elf.bags.filter((id) => !banked.has(id));
    for (const id of fresh) banked.add(id);
    if (!h.on) {
      h.on = true; respawnAt = { x: h.x, y: h.top };
      play('checkpoint');
      pops.push({ x: h.x, y: h.top - 80, text: fresh.length ? 'Checkpoint! Bags are safe' : 'Checkpoint!', t: 0 });
    } else if (fresh.length) pops.push({ x: h.x, y: h.top - 80, text: 'Bags are safe', t: 0 });
  }
  // Santa: won't go anywhere without his goon bag
  if (!elf.dying && elf.bags.length < bagsNeeded && elf.x > L.santa.x - 30) {
    elf.x = L.santa.x - 31;
    elf.vx = Math.min(elf.vx, 0);
    if (time - noBagT > 2.2) {
      noBagT = time;
      play('santaWaits');
      const left = bagsNeeded - elf.bags.length;
      const text = bagsNeeded === 1 ? 'Oi! Where’s me goon bag?' : elf.bags.length ? `Still ${left} more goon bag${left > 1 ? 's' : ''} to find!` : `Oi! Where’s me ${bagsNeeded} goon bags?`;
      pops.push({ x: L.santa.x, y: L.santa.top - 90, text, t: 0 });
    }
  } else if (!elf.dying && elf.x > L.santa.x - 30) {
    state = 'won'; winT = 0; elf.vx = 0; dashWas = false; trail = [];
    music(false);
    play('win');
    elf.bags = []; santaHasBag = true;
    pops.push({ x: L.santa.x, y: L.santa.top - 90, text: bagsNeeded > 1 ? 'Ripper! All me goon bags!' : 'Ripper! Me goon bag!', t: 0 });
  }

  stepSparks(dt);
  for (const p of pops) p.t += dt;
  pops = pops.filter((p) => p.t < 1.4);
  // The camera follows, looking a bit ahead
  const want = clamp(elf.x - W * 0.4 + elf.face * W * 0.06, 0, Math.max(0, L.end - W));
  cam += (want - cam) * Math.min(1, dt * 6);
  updateHud();
}

function stepSparks(dt) {
  for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += (s.bulb ? 700 : 300) * dt; s.life -= dt; }
  sparks = sparks.filter((s) => s.life > 0);
}

// ---------- Drawing ----------
const mix = (a, b, t) => {
  const pa = a.match(/\w\w/g).map((v) => parseInt(v, 16));
  const pb = b.match(/\w\w/g).map((v) => parseInt(v, 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
};

function draw() {
  if (!L) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const sxk = shake ? rand(-shake, shake) : 0;
  if (shake) shake = shake < 0.3 ? 0 : shake * 0.8;
  ctx.setTransform(scale, 0, 0, scale, sxk * scale, 0);
  const dusk = Math.min(1, L.def.dusk + 0.12 * (cam / L.end));
  drawSky(dusk);

  ctx.save();
  ctx.translate(-cam, 0);
  for (const t of L.trees) drawTreeTrunk(t);
  for (const r of L.roofs) drawRoof(r, dusk);
  for (const s of L.solar) drawSolar(s);
  for (const n of L.neighbours) drawNeighbour(n);
  for (const n of L.nests) drawNest(n);
  for (const pl of L.platforms) drawPlatform(pl);
  for (const z of L.sizzles) drawSizzle(z);
  for (const s of L.signs) drawSign(s);
  for (const h of L.hoists) drawHoist(h);
  drawSanta(L.santa.x, L.santa.top);
  for (const s of L.sprinklers) drawSprinkler(s.x, s.top, s.on);
  for (const b of L.blocks) if (!b.broken) drawBlock(b);
  for (const b of L.bulbs) drawBulb(b);
  for (const p of pickups) drawPickup(p);
  for (const e of L.enemies) drawCritter(e);
  for (const t of L.trees) drawTreeTop(t);
  for (const t of trail) drawGhost(t);
  drawElf();
  for (const s of sparks) {
    ctx.globalAlpha = Math.max(0, Math.min(1, s.life * 2));
    ctx.fillStyle = s.c;
    if (s.bulb) { ctx.beginPath(); ctx.ellipse(s.x, s.y, 5, 6.5, 0, 0, Math.PI * 2); ctx.fill(); } else { const z = s.size || 3; ctx.fillRect(s.x - z / 2, s.y - z / 2, z, z); }
  }
  ctx.globalAlpha = 1;
  for (const e of L.enemies) if (e.say && e.say.t < 1.8 && !e.dead && !e.hiding) drawBubble(e.x, e.y - e.h - 12, e.say.text, Math.min(1, (1.8 - e.say.t) * 4));
  for (const n of L.neighbours) if (n.t > 0 && n.t < 2.6) drawBubble(n.x + 30, n.top + 26, n.line, Math.min(1, (2.6 - n.t) * 4));
  for (const p of pops) drawPop(p);
  ctx.restore();
}

function drawSky(dusk) {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, mix('#ff8a4c', '#0b1a2a', dusk));
  sky.addColorStop(1, mix('#ffd27a', '#1d3c63', dusk));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  if (dusk > 0.45) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(1, (dusk - 0.45) * 2)})`;
    for (let i = 0; i < 40; i++) ctx.fillRect(hash(i) * W, hash(i + 99) * H * 0.5, 1.4, 1.4);
  }
  ctx.fillStyle = mix('#fff1b8', '#fff8e0', dusk);
  ctx.globalAlpha = 1 - dusk * 0.6;
  ctx.beginPath(); ctx.arc(W * 0.72, 110 + dusk * 200, 34, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  // Far hills and gum trees
  ctx.fillStyle = mix('#c46a4a', '#14233a', dusk);
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W + 10; x += 10) { const wx = x + cam * 0.12; ctx.lineTo(x, 200 + Math.sin(wx / 160) * 16 + Math.sin(wx / 57) * 6); }
  ctx.lineTo(W, H);
  ctx.fill();
  for (let i = Math.floor((cam * 0.12) / 140) - 1; i < (cam * 0.12 + W) / 140 + 1; i++) {
    if (hash(i) < 0.45) continue;
    const tx = i * 140 + hash(i + 7) * 60 - cam * 0.12;
    const ty = 200 + Math.sin((tx + cam * 0.12) / 160) * 16;
    ctx.fillRect(tx - 2, ty - 40, 4, 42);
    ctx.beginPath(); ctx.ellipse(tx, ty - 46, 20, 13, 0, 0, Math.PI * 2); ctx.ellipse(tx + 12, ty - 36, 14, 9, 0, 0, Math.PI * 2); ctx.fill();
  }
  // The suburb behind, its lights coming on as night falls
  const mid = mix('#9a5a4a', '#101d30', dusk);
  for (let i = Math.floor((cam * 0.4) / 110) - 1; i < (cam * 0.4 + W) / 110 + 1; i++) {
    const hx = i * 110 - cam * 0.4;
    const hw = 70 + hash(i) * 30;
    const top = 222 - hash(i + 3) * 26;
    ctx.fillStyle = mid;
    ctx.beginPath(); ctx.moveTo(hx - 6, top); ctx.lineTo(hx + hw / 2, top - 22); ctx.lineTo(hx + hw + 6, top); ctx.closePath(); ctx.fill();
    ctx.fillRect(hx, top, hw, H - top);
    if (dusk > 0.3) {
      ctx.fillStyle = `rgba(255,210,122,${Math.min(0.85, (dusk - 0.3) * 2)})`;
      ctx.fillRect(hx + 12, top + 14, 12, 10);
      if (hash(i + 5) > 0.4) ctx.fillRect(hx + hw - 24, top + 14, 12, 10);
    }
    if (dusk > 0.4 && hash(i + 11) > 0.35) {
      for (let k = 0; k <= 6; k++) {
        const on = 0.5 + 0.5 * Math.sin(time * 4 + k + i);
        ctx.fillStyle = BULB_COLOURS[(k + i) % 5];
        ctx.globalAlpha = Math.min(1, (dusk - 0.4) * 2.5) * (0.6 + on * 0.4);
        ctx.beginPath(); ctx.arc(hx - 4 + (k / 6) * (hw + 8), top + 1 + Math.sin((k / 6) * Math.PI) * 3, 1.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
}

const onScreen = (x, pad = 60) => x > cam - pad && x < cam + W + pad;

function drawRoof(r, dusk) {
  if (r.x > cam + W || r.x + r.w < cam) return;
  const x0 = r.x;
  ctx.fillStyle = r.wall;
  ctx.fillRect(x0 + 6, r.top + 14, r.w - 12, H - r.top);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(x0 + 6, r.top + 14, r.w - 12, H - r.top);
  for (let wx = x0 + 40; wx < x0 + r.w - 60; wx += 120) {
    ctx.fillStyle = dusk > 0.35 ? '#ffd27a' : '#a9c4dd';
    ctx.fillRect(wx, r.top + 40, 34, 28);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(wx, r.top + 40, 34, 28);
  }
  ctx.fillStyle = r.style ? '#c8643c' : '#9aa5b1';
  ctx.fillRect(x0, r.top, r.w, 14);
  ctx.fillStyle = r.style ? '#a84e2c' : '#7d8793';
  if (r.style) for (let k = 0; k < r.w; k += 14) ctx.fillRect(x0 + k, r.top + 6, 12, 2);
  else for (let k = 0; k < r.w; k += 7) ctx.fillRect(x0 + k, r.top, 2, 14);
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(x0 - 2, r.top + 13, r.w + 4, 3);
  for (let k = 10; k < r.w - 5; k += 22) {
    ctx.fillStyle = BULB_COLOURS[Math.floor((r.x + k) / 22) % 5];
    ctx.globalAlpha = 0.5 + dusk * 0.5;
    ctx.beginPath(); ctx.arc(x0 + k, r.top + 20, 2.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawBulb(b) {
  if (!onScreen(b.x) || (b.taken && b.t > 0.4)) return;
  const by = b.y + Math.sin(time * 4 + b.x) * 3 - (b.taken ? b.t * 60 : 0);
  ctx.globalAlpha = b.taken ? Math.max(0, 1 - b.t / 0.4) : 1;
  ctx.fillStyle = b.c;
  ctx.beginPath(); ctx.ellipse(b.x, by + 2, 5.5, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.ellipse(b.x - 2, by, 1.6, 2.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(b.x - 3, by - 8, 6, 4);
  ctx.globalAlpha = 1;
}

function drawBlock(b) {
  if (!onScreen(b.x)) return;
  const y = b.y - (b.bump > 0 ? Math.sin((b.bump / 0.15) * Math.PI) * 7 : 0);
  const S = BLOCK;
  ctx.save();
  ctx.translate(b.x, y);
  if (b.type === 'p' || b.type === 'm') {
    // A wrapped present with a gold ribbon (the big ones are green)
    ctx.fillStyle = b.type === 'm' ? '#2f9a52' : '#d8333c';
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#ffcf5a';
    ctx.fillRect(S / 2 - 3, 0, 6, S); ctx.fillRect(0, S / 2 - 3, S, 6);
    ctx.beginPath(); ctx.ellipse(S / 2 - 5, -2, 5, 3.5, -0.4, 0, Math.PI * 2); ctx.ellipse(S / 2 + 5, -2, 5, 3.5, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(2, 2, 6, 3);
    const glint = (time * 0.8 + b.x * 0.01) % 2;
    if (glint < 0.3) { ctx.fillStyle = `rgba(255,255,255,${0.5 - glint})`; ctx.fillRect(glint * S * 3, 0, 4, S); }
  } else if (b.type === 'c') {
    // A Christmas cracker on a purple box
    ctx.fillStyle = '#7a3fb0';
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#ffcf5a';
    ctx.fillRect(7, 10, 14, 8);
    ctx.beginPath(); ctx.moveTo(7, 14); ctx.lineTo(2, 9); ctx.lineTo(2, 19); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(21, 14); ctx.lineTo(26, 9); ctx.lineTo(26, 19); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e23c45'; ctx.fillRect(12, 10, 4, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(2, 2, 6, 3);
  } else if (b.type === 'v') {
    // A yellow box with a Vegemite jar on it
    ctx.fillStyle = '#ffcf2a'; ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#d8232a'; ctx.fillRect(0, 0, S, 4); ctx.fillRect(0, S - 4, S, 4);
    drawVegemite(S / 2, S - 5, 0.8);
    ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(2, 5, 5, 2);
  } else if (b.type === 'g') {
    // A wooden crate of mangoes
    ctx.fillStyle = '#c99a5a'; ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#a8793e';
    for (let k = 0; k < 4; k++) ctx.fillRect(0, k * 7 + 5, S, 2);
    ctx.fillStyle = '#ffa53a';
    ctx.beginPath(); ctx.ellipse(9, 4, 6, 4.5, -0.3, 0, Math.PI * 2); ctx.ellipse(19, 4, 6, 4.5, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e2543a';
    ctx.beginPath(); ctx.ellipse(11, 3, 3, 2, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5a3a1a'; ctx.font = '800 7px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('QLD', S / 2, 22);
  } else if (b.type === 'e') {
    // The classic blue esky with a white lid
    ctx.fillStyle = '#2f7fd0'; ctx.fillRect(0, 6, S, S - 6);
    ctx.fillStyle = '#f4f7fa'; ctx.fillRect(-1, 0, S + 2, 8);
    ctx.fillStyle = '#d0d8e0'; ctx.fillRect(-1, 6, S + 2, 2);
    ctx.fillStyle = '#f4f7fa'; ctx.fillRect(S / 2 - 6, 12, 12, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(2, 10, 3, S - 14);
  } else {
    // An empty cardboard box
    ctx.fillStyle = '#b98a55'; ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#d9b27a'; ctx.fillRect(S / 2 - 3, 0, 6, S);
    ctx.strokeStyle = '#8a6438'; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, S - 1, S - 1);
  }
  ctx.restore();
}

function drawPickup(p) {
  if (!onScreen(p.x)) return;
  ctx.save();
  ctx.translate(p.x, p.y);
  if (p.type === 'vegemite') {
    ctx.translate(0, -2 - Math.abs(Math.sin(time * 3)) * 3);
    drawVegemite(0, 0, 1);
  } else if (p.type === 'bag') {
    // Santa's goon bag, bobbing where it landed with a glint
    ctx.translate(0, -2 - Math.abs(Math.sin(time * 3)) * 3);
    drawGoonBag(0, 0, 1);
    if (Math.sin(time * 5) > 0.6) { ctx.fillStyle = '#fff'; ctx.fillRect(8, -20, 2, 2); ctx.fillRect(7, -19, 4, 0.8); }
  } else if (p.type === 'mango') {
    ctx.translate(0, -7); ctx.rotate(p.bounces >= 3 ? 0.3 : time * 4); // spins while it bounces, then rests
    ctx.fillStyle = '#ffa53a'; ctx.beginPath(); ctx.ellipse(0, 0, 8, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e2543a'; ctx.beginPath(); ctx.ellipse(-3, -2, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3f9a3a'; ctx.fillRect(3, -7, 3, 3);
  } else {
    // An icy pole
    ctx.fillStyle = '#e8c48a'; ctx.fillRect(-1.5, -6, 3, 6);
    ctx.fillStyle = '#3fd46a'; ctx.fillRect(-5, -13, 10, 7);
    ctx.fillStyle = '#ffcf5a'; ctx.fillRect(-5, -20, 10, 7);
    ctx.fillStyle = '#e23c45'; ctx.beginPath(); ctx.roundRect(-5, -27, 10, 8, [4, 4, 0, 0]); ctx.fill();
  }
  ctx.restore();
}

/** A jar of Vegemite: dark glass, yellow lid, red and yellow label. */
function drawVegemite(x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = '#3a2410'; ctx.beginPath(); ctx.roundRect(-8, -18, 16, 18, 3); ctx.fill();
  ctx.fillStyle = '#ffcf2a'; ctx.fillRect(-8.5, -22, 17, 5);
  ctx.fillStyle = '#d8232a'; ctx.fillRect(-8, -14, 16, 9);
  ctx.fillStyle = '#ffcf2a'; ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(5, -9.5); ctx.lineTo(0, -6); ctx.lineTo(-5, -9.5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(-6, -17, 2, 14);
  ctx.restore();
}

function drawBubble(x, y, text, alpha = 1) {
  if (!onScreen(x, 120)) return;
  ctx.font = '700 9px "Bricolage Grotesque Variable", system-ui, sans-serif';
  const w = ctx.measureText(text).width + 12;
  const bx = clamp(x - w / 2, cam + 4, cam + W - w - 4);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.roundRect(bx, y - 16, w, 16, 6); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.lineTo(x, y + 5); ctx.lineTo(x + 4, y); ctx.fill();
  ctx.fillStyle = '#2a1d12'; ctx.textAlign = 'center';
  ctx.fillText(text, bx + w / 2, y - 5);
  ctx.globalAlpha = 1;
}

/** Solar panels on a roof: slippery as. */
function drawSolar(s) {
  if (!onScreen(s.x, s.w)) return;
  for (let x = s.x; x < s.x + s.w - 2; x += 30) {
    const w = Math.min(28, s.x + s.w - x);
    ctx.fillStyle = '#1f3558'; ctx.fillRect(x, s.top - 4, w, 6);
    ctx.fillStyle = '#5b86c4';
    for (let k = 3; k < w; k += 7) ctx.fillRect(x + k, s.top - 4, 1, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(x + 2, s.top - 4, w - 4, 1);
  }
}

/** A TV aerial or a satellite dish on the roof, with a ledge on top to stand on. */
function drawPlatform(pl) {
  if (!onScreen(pl.x, 80)) return;
  const cx = pl.x + pl.w / 2;
  if (pl.kind === 'aerial') {
    ctx.strokeStyle = '#8f969e'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(cx, pl.top); ctx.lineTo(cx, pl.y); ctx.stroke();
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) { const y = pl.y + 14 + k * 10; const half = 16 - k * 4; ctx.beginPath(); ctx.moveTo(cx - half, y); ctx.lineTo(cx + half, y); ctx.stroke(); }
    ctx.fillStyle = '#b9c0c8'; ctx.fillRect(pl.x, pl.y, pl.w, 4);
    ctx.fillStyle = '#8f969e'; for (let k = 0; k < 6; k++) ctx.fillRect(pl.x + 2 + k * 8, pl.y - 6, 1.5, 6);
  } else {
    ctx.strokeStyle = '#8f969e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx, pl.top); ctx.lineTo(cx, pl.y + 8); ctx.stroke();
    ctx.fillStyle = '#e6e9ec';
    ctx.beginPath(); ctx.ellipse(cx, pl.y + 2, pl.w / 2, 9, 0, 0, Math.PI); ctx.fill();
    ctx.strokeStyle = '#9aa3ad'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#cfd4d9'; ctx.fillRect(pl.x, pl.y, pl.w, 3);
    ctx.strokeStyle = '#6b737c'; ctx.beginPath(); ctx.moveTo(cx, pl.y + 2); ctx.lineTo(cx + 6, pl.y - 10); ctx.stroke();
    ctx.fillStyle = '#6b737c'; ctx.fillRect(cx + 4, pl.y - 13, 5, 4);
  }
}

/** A sausage sizzle: a little BBQ with snags on the hotplate and some smoke. */
function drawSizzle(z) {
  if (!onScreen(z.x, 80)) return;
  const x = z.x; const y = z.top;
  for (let k = 0; k < 4; k++) {
    const a = (time * 0.6 + k / 4) % 1;
    ctx.fillStyle = `rgba(230,230,230,${(1 - a) * 0.45})`;
    ctx.beginPath(); ctx.arc(x + Math.sin(time + k) * 6, y - 40 - a * 50, 5 + a * 8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#3a3a40'; ctx.fillRect(x - 18, y - 16, 3, 16); ctx.fillRect(x + 15, y - 16, 3, 16);
  ctx.fillStyle = '#2a2a30'; ctx.fillRect(x - 20, y - 30, 40, 14);
  ctx.fillStyle = '#55555c'; ctx.fillRect(x - 20, y - 32, 40, 3);
  for (let k = 0; k < z.snags + 1; k++) {
    ctx.fillStyle = '#a8462a'; ctx.beginPath(); ctx.roundRect(x - 14 + k * 10, y - 37, 8, 4, 2); ctx.fill();
  }
  // A little sign
  ctx.fillStyle = '#fff'; ctx.fillRect(x + 22, y - 40, 34, 14);
  ctx.fillStyle = '#c92e37'; ctx.font = '800 6px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('SNAGS', x + 39, y - 34); ctx.fillText('$2', x + 39, y - 28);
  ctx.fillStyle = '#7a5230'; ctx.fillRect(x + 38, y - 26, 2, 26);
}

/** A neighbour leaning out of the top window when you're on their roof. */
function drawNeighbour(n) {
  if (!onScreen(n.x, 80)) return;
  const x = n.x; const y = n.top + 36;
  ctx.fillStyle = '#ffd27a'; ctx.fillRect(x - 16, y, 32, 30);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(x - 16, y, 32, 30);
  const out = n.t > 0 ? Math.min(1, n.t * 4) * (n.t < 3 ? 1 : Math.max(0, 1 - (n.t - 3) * 2)) : 0;
  ctx.save();
  ctx.beginPath(); ctx.rect(x - 16, y - 40, 32, 70); ctx.clip();
  const py = y + 30 - out * 22;
  ctx.fillStyle = '#e8c0a0'; ctx.beginPath(); ctx.arc(x, py - 6, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#6a4a2a'; ctx.beginPath(); ctx.arc(x, py - 9, 7, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#2f6fb0'; ctx.fillRect(x - 9, py + 1, 18, 14);
  ctx.fillStyle = '#1d140c'; ctx.fillRect(x - 3, py - 7, 1.6, 1.6); ctx.fillRect(x + 2, py - 7, 1.6, 1.6);
  ctx.restore();
  if (out > 0.5) {
    // Shaking a fist
    ctx.strokeStyle = '#e8c0a0'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    const sh = Math.sin(time * 18) * 2;
    ctx.beginPath(); ctx.moveTo(x + 8, y + 10); ctx.lineTo(x + 18 + sh, y - 2); ctx.stroke();
    ctx.fillStyle = '#e8c0a0'; ctx.beginPath(); ctx.arc(x + 19 + sh, y - 4, 3, 0, Math.PI * 2); ctx.fill();
  }
}

/** A magpie's nest box on a pole. */
function drawNest(n) {
  if (!onScreen(n.x, 60)) return;
  ctx.fillStyle = '#7a5230'; ctx.fillRect(n.x - 1.5, n.top - 56, 3, 56);
  ctx.fillStyle = '#9a6a3a'; ctx.fillRect(n.x - 10, n.top - 74, 20, 18);
  ctx.fillStyle = '#5a3a1a'; ctx.beginPath(); ctx.moveTo(n.x - 13, n.top - 73); ctx.lineTo(n.x, n.top - 82); ctx.lineTo(n.x + 13, n.top - 73); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2a1d12'; ctx.beginPath(); ctx.arc(n.x, n.top - 66, 3.5, 0, Math.PI * 2); ctx.fill();
}

/** A gum tree behind the house (drop bears), or just a branch hanging over (huntsmen). */
function drawTreeTrunk(t) {
  if (!onScreen(t.x, 160)) return;
  if (t.kind === 'gum') {
    ctx.fillStyle = '#d8cfc0';
    ctx.beginPath(); ctx.moveTo(t.x + 40, H); ctx.lineTo(t.x + 30, t.top - 120); ctx.lineTo(t.x + 38, t.top - 120); ctx.lineTo(t.x + 54, H); ctx.fill();
  }
}
function drawTreeTop(t) {
  if (!onScreen(t.x, 160)) return;
  ctx.fillStyle = '#4f7a3a';
  if (t.kind === 'gum') {
    ctx.strokeStyle = '#d8cfc0'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(t.x + 34, t.top - 118); ctx.lineTo(t.x, t.top - 150); ctx.stroke();
    for (const [dx, dy, rx, ry] of [[-6, -158, 30, 16], [20, -150, 26, 14], [-30, -150, 20, 12], [4, -170, 22, 12]]) {
      ctx.beginPath(); ctx.ellipse(t.x + dx, t.top + dy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    // A branch reaching in from the top of the screen, with the spider's thread hanging off it
    ctx.strokeStyle = '#8a7a66'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(t.x - 70, t.top - 232); ctx.quadraticCurveTo(t.x - 20, t.top - 200, t.x + 30, t.top - 200); ctx.stroke();
    for (const [dx, dy] of [[-40, -210], [0, -200], [30, -196]]) { ctx.beginPath(); ctx.ellipse(t.x + dx, t.top + dy, 14, 6, 0.3, 0, Math.PI * 2); ctx.fill(); }
  }
}

/** A silver cask-wine bag with its little red tap, sitting on (x, y). */
function drawGoonBag(x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const g = ctx.createLinearGradient(-11, -18, 11, 0);
  g.addColorStop(0, '#f2f4f6'); g.addColorStop(0.45, '#9aa3ad'); g.addColorStop(0.7, '#e4e8ec'); g.addColorStop(1, '#8a929b');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.roundRect(-11, -17, 22, 16, 6); ctx.fill();
  ctx.strokeStyle = '#6b737c'; ctx.lineWidth = 0.8; ctx.stroke();
  ctx.fillStyle = '#c92e37'; ctx.fillRect(-6, -13, 9, 6);
  ctx.fillStyle = '#fff'; ctx.fillRect(-5, -11, 7, 1.2);
  ctx.fillStyle = '#c92e37'; ctx.fillRect(8, -7, 5, 4); ctx.fillRect(11, -4, 2, 3);
  ctx.restore();
}

function drawSign(s) {
  if (!onScreen(s.x, 160)) return;
  ctx.font = '700 9px "Bricolage Grotesque Variable", system-ui, sans-serif';
  const w = ctx.measureText(s.text).width + 14;
  ctx.fillStyle = '#7a5230';
  ctx.fillRect(s.x - 1.5, s.top - 34, 3, 34);
  ctx.fillStyle = '#c99a5a';
  ctx.beginPath(); ctx.roundRect(s.x - w / 2, s.top - 52, w, 18, 3); ctx.fill();
  ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#2a1d12'; ctx.textAlign = 'center';
  ctx.fillText(s.text, s.x, s.top - 40);
}

function drawHoist(h) {
  if (!onScreen(h.x, 80)) return;
  const x = h.x; const y = h.top;
  ctx.strokeStyle = '#b9c0c8'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 62); ctx.stroke();
  // The Hills Hoist spins slowly once it's yours, with the washing out
  const a = h.on ? time * 1.2 : 0.3;
  ctx.lineWidth = 2;
  for (let k = 0; k < 4; k++) {
    const ang = a + (k * Math.PI) / 2;
    const ex = x + Math.cos(ang) * 34; const ey = y - 62 + Math.sin(ang) * 6;
    ctx.beginPath(); ctx.moveTo(x, y - 66); ctx.lineTo(ex, ey); ctx.stroke();
    if (Math.sin(ang) > -0.2) {
      ctx.fillStyle = h.on ? BULB_COLOURS[k] : '#8f969e';
      ctx.fillRect(ex - 5, ey, 10, 12);
    }
  }
  if (h.on) { ctx.fillStyle = '#ffcf5a'; ctx.beginPath(); ctx.arc(x, y - 68, 3, 0, Math.PI * 2); ctx.fill(); }
}

function drawSanta(x, y) {
  if (!onScreen(x, 120)) return;
  // A brick chimney
  ctx.fillStyle = '#a8463a'; ctx.fillRect(x + 24, y - 54, 30, 54);
  ctx.fillStyle = '#c45a4a'; ctx.fillRect(x + 20, y - 60, 38, 8);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) ctx.fillRect(x + 24 + c * 10 + (r % 2) * 5, y - 50 + r * 9, 8, 1.5);
  // Santa in his summer gear: shorts and a red singlet, waving
  const wave = state === 'won' ? Math.sin(time * 10 + winT * 10) * 0.6 : Math.sin(time * 3) * 0.3;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = '#f2c8a6'; ctx.fillRect(-7, -16, 5, 16); ctx.fillRect(2, -16, 5, 16);
  ctx.fillStyle = '#2f6fb0'; ctx.fillRect(-10, -26, 20, 11);
  ctx.fillStyle = '#e23c45'; ctx.beginPath(); ctx.ellipse(0, -36, 14, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1d140c'; ctx.fillRect(-14, -28, 28, 3);
  ctx.fillStyle = '#ffcf5a'; ctx.fillRect(-3, -29, 6, 5);
  ctx.fillStyle = '#f2c8a6'; ctx.beginPath(); ctx.arc(0, -54, 8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(0, -49, 10, 10, 0, 0, Math.PI); ctx.fill();
  ctx.fillStyle = '#1d140c'; ctx.fillRect(-4, -57, 2, 2); ctx.fillRect(2, -57, 2, 2);
  ctx.fillStyle = '#e23c45'; ctx.beginPath(); ctx.moveTo(-9, -60); ctx.quadraticCurveTo(0, -76, 12, -66); ctx.lineTo(9, -60); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fillRect(-10, -62, 20, 4); ctx.beginPath(); ctx.arc(13, -66, 3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#f2c8a6'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-12, -40); ctx.lineTo(-18 - Math.sin(wave) * 6, -58 + Math.cos(wave) * 4); ctx.stroke();
  if (santaHasBag) for (let k = 0; k < bagsNeeded; k++) drawGoonBag(14 + k * 9, -24 + k * 4, 0.9);
  ctx.restore();
}

function drawSprinkler(x, y, on) {
  if (!onScreen(x)) return;
  ctx.fillStyle = '#2f6fb0'; ctx.fillRect(x - 6, y - 8, 12, 8);
  ctx.fillStyle = '#ffcf5a'; ctx.fillRect(x - 2, y - 13, 4, 6);
  ctx.fillStyle = on ? 'rgba(150,210,255,0.9)' : 'rgba(150,210,255,0.35)';
  const n = on ? 14 : 3;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + ((i / (n - 1 || 1)) - 0.5) * 1.6;
    const r = on ? 22 + ((time * 120 + i * 13) % 30) : 8;
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.7, y - 12 + Math.sin(a) * r, on ? 2.2 : 1.6, 0, Math.PI * 2); ctx.fill();
  }
}

function drawCritter(e) {
  if (!onScreen(e.x)) return;
  if (e.type === 'spider' && !e.dead) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(e.x, e.anchor); ctx.lineTo(e.x, e.y - e.h); ctx.stroke();
  }
  ctx.save();
  ctx.translate(e.x, e.y);
  if (e.dead) { ctx.translate(0, -e.h / 2); ctx.scale(1, -1); ctx.translate(0, -e.h / 2); }
  ctx.scale(e.dir || 1, 1); // drawn facing right; flipped to face left (spiders face you)
  if (e.type === 'possum') {
    ctx.strokeStyle = '#3a3a40'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-12, -8); ctx.quadraticCurveTo(-26, -10, -24, -22); ctx.stroke();
    ctx.fillStyle = '#7d7f88';
    ctx.beginPath(); ctx.ellipse(0, -9, 15, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(14, -12, 7, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5a5c64'; ctx.beginPath(); ctx.ellipse(15, -19, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff4b0'; ctx.beginPath(); ctx.arc(17, -13, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a1d12'; ctx.beginPath(); ctx.arc(21, -11, 1.4, 0, Math.PI * 2); ctx.fill();
    const step = Math.sin(time * 12 + e.x) * 2;
    ctx.fillStyle = '#5a5c64'; ctx.fillRect(-8 + step, -3, 4, 3); ctx.fillRect(6 - step, -3, 4, 3);
  } else if (e.type === 'spider') {
    // A big hairy huntsman: light brown with a dark outline, so it shows up at night too
    ctx.translate(0, -9); ctx.scale(1.6, 1.6); ctx.translate(0, 9);
    const wig = Math.sin(time * 8) * 1.5;
    ctx.lineCap = 'round';
    for (const [col, lw] of [['#2a1a10', 3.2], ['#b08560', 1.8]]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw;
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
        const a = -0.9 + k * 0.6;
        ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(s * (8 + k), -8 + a * 6 - 4); ctx.lineTo(s * (13 + k * 1.5), -8 + a * 9 + wig); ctx.stroke();
      }
    }
    ctx.strokeStyle = '#2a1a10'; ctx.lineWidth = 1.2;
    ctx.fillStyle = '#c0966c'; ctx.beginPath(); ctx.ellipse(0, -9, 6, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#a87c55'; ctx.beginPath(); ctx.ellipse(0, -3, 5, 4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillRect(-3, -12.5, 2.2, 2.2); ctx.fillRect(0.8, -12.5, 2.2, 2.2);
    ctx.fillStyle = '#111'; ctx.fillRect(-2.4, -11.9, 1.2, 1.2); ctx.fillRect(1.4, -11.9, 1.2, 1.2);
  } else if (e.type === 'dropbear') {
    // A drop bear: a koala gone wrong. Red eyes, fangs.
    ctx.fillStyle = '#8a8f96';
    ctx.beginPath(); ctx.ellipse(0, -11, 11, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4, -22, 9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-3, -29, 5, 0, Math.PI * 2); ctx.arc(11, -29, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e6e8ea'; ctx.beginPath(); ctx.arc(-3, -29, 2.5, 0, Math.PI * 2); ctx.arc(11, -29, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a2a30'; ctx.beginPath(); ctx.ellipse(8, -20, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff3a3a'; ctx.fillRect(1, -25, 2.5, 2.5); ctx.fillRect(9, -25, 2.5, 2.5);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(6, -16); ctx.lineTo(7, -13); ctx.lineTo(8, -16); ctx.fill();
    ctx.beginPath(); ctx.moveTo(9, -16); ctx.lineTo(10, -13); ctx.lineTo(11, -16); ctx.fill();
    ctx.strokeStyle = '#2a2a30'; ctx.lineWidth = 1.5;
    for (const s of [-8, 8]) { ctx.beginPath(); ctx.moveTo(s, -4); ctx.lineTo(s + 2, 0); ctx.stroke(); }
  } else if (e.type === 'ibis') {
    // A bin chicken: white body, bald black head, long curved beak
    const walk = e.pause > 0 ? 0 : Math.sin(time * 10 + e.x) * 3;
    ctx.strokeStyle = '#1d1d22'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-2, -12); ctx.lineTo(-2 + walk, 0); ctx.moveTo(3, -12); ctx.lineTo(3 - walk, 0); ctx.stroke();
    ctx.fillStyle = '#eef0ee'; ctx.beginPath(); ctx.ellipse(0, -18, 11, 8, -0.15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a2a30'; ctx.beginPath(); ctx.moveTo(-10, -20); ctx.lineTo(-16, -14); ctx.lineTo(-8, -15); ctx.fill();
    ctx.strokeStyle = '#eef0ee'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(6, -22); ctx.quadraticCurveTo(10, -28, 8, -32); ctx.stroke();
    ctx.fillStyle = '#1d1d22'; ctx.beginPath(); ctx.arc(9, -33, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1d1d22'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(12, -33); ctx.quadraticCurveTo(20, -30, 22, -22); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillRect(9, -35, 1.6, 1.6);
  } else {
    // A magpie, flapping
    const flap = Math.sin(time * 14 + e.x0) * 6;
    ctx.fillStyle = '#1d1d22'; ctx.beginPath(); ctx.ellipse(0, -8, 12, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f4f4f4'; ctx.beginPath(); ctx.ellipse(-3, -10, 6, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1d1d22'; ctx.beginPath(); ctx.moveTo(-2, -10); ctx.lineTo(-10, -10 - flap * 1.6); ctx.lineTo(4, -10); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-10, -8); ctx.lineTo(-18, -12); ctx.lineTo(-17, -5); ctx.fill();
    ctx.beginPath(); ctx.arc(11, -11, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#cfd2d6'; ctx.beginPath(); ctx.moveTo(15, -12); ctx.lineTo(21, -10); ctx.lineTo(15, -9); ctx.fill();
    ctx.fillStyle = '#ff8a3a'; ctx.fillRect(11, -13, 2, 2);
  }
  ctx.restore();
}

/** A gold afterimage left behind while dashing. */
function drawGhost(t) {
  ctx.save();
  ctx.globalAlpha = 0.35 * (1 - t.t / 0.22);
  ctx.translate(t.x, t.y);
  ctx.scale(t.face, 1);
  ctx.rotate(0.28);
  ctx.fillStyle = '#ffcf5a';
  ctx.beginPath(); ctx.roundRect(-8, -38, 16, 26, 5); ctx.fill();
  ctx.beginPath(); ctx.arc(0, -46, 8, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(-5, -14, 10, 12);
  ctx.restore();
}

function drawElf() {
  if (elf.invuln > 0 && !elf.dying && Math.floor(elf.invuln * 14) % 2) return; // flashing after a hit
  const moving = elf.onGround && Math.abs(elf.vx) > 5 && !elf.dying;
  const fast = Math.abs(elf.vx) > WALK + 10;
  const t = moving ? elf.runT * 0.06 : 0;
  const swing = Math.sin(t) * (fast ? 12 : 9);
  ctx.save();
  ctx.translate(elf.x, elf.y);
  if (elf.dying) { ctx.translate(0, -20); ctx.rotate(elf.dying * 8); ctx.translate(0, 20); }
  else if (elf.flip > 0) { ctx.translate(0, -22); ctx.rotate(elf.face * (1 - elf.flip / 0.35) * Math.PI * 2); ctx.translate(0, 22); }
  ctx.scale(elf.face, 1);
  if (fast) {
    // Speed lines streaming off behind him
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) {
      const ly = -10 - k * 11 + Math.sin(time * 30 + k) * 2;
      const len = 18 + ((time * 400 + k * 37) % 26);
      ctx.beginPath(); ctx.moveTo(-14 - k * 2, ly); ctx.lineTo(-14 - k * 2 - len, ly); ctx.stroke();
    }
    ctx.rotate(0.28); // leaning right into it
  }
  if (elf.vegemite > 0 && !elf.dying) {
    ctx.fillStyle = `rgba(255,207,90,${0.18 + Math.sin(time * 12) * 0.08})`;
    ctx.beginPath(); ctx.ellipse(0, -28, 20, 32, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.lineCap = 'round';
  // Legs and thongs
  ctx.strokeStyle = '#f6d2b5'; ctx.lineWidth = 4.5;
  const legs = elf.onGround ? [[swing, 0], [-swing, 0]] : [[6, -4], [-4, -2]];
  for (const [dx, dy] of legs) {
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(dx, -2 + dy); ctx.stroke();
    ctx.fillStyle = '#2f6fb0'; ctx.fillRect(dx - 4, -2 + dy, 9, 2.5);
  }
  // Board shorts
  ctx.fillStyle = '#2f6fb0';
  ctx.beginPath(); ctx.moveTo(-8, -26); ctx.lineTo(8, -26); ctx.lineTo(9, -13); ctx.lineTo(-9, -13); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffcf5a';
  for (const [dx, dy] of [[-4, -22], [4, -18], [-1, -16]]) { ctx.beginPath(); ctx.arc(dx, dy, 1.5, 0, Math.PI * 2); ctx.fill(); }
  // Singlet and arms (pumping hard when dashing, up when jumping)
  ctx.fillStyle = '#2fa84f';
  ctx.fillRect(-7, -38, 14, 13);
  ctx.strokeStyle = '#f6d2b5'; ctx.lineWidth = 3.5;
  ctx.beginPath();
  if (!elf.onGround && !elf.dying) { ctx.moveTo(-6, -35); ctx.lineTo(-10, -46); ctx.moveTo(6, -35); ctx.lineTo(9, -47); }
  else if (fast) { ctx.moveTo(-6, -35); ctx.lineTo(-14, -30 + swing * 0.3); ctx.moveTo(6, -35); ctx.lineTo(13, -38 - swing * 0.3); }
  else { ctx.moveTo(-6, -35); ctx.lineTo(-10 - swing * 0.4, -25); ctx.moveTo(6, -35); ctx.lineTo(10 + swing * 0.4, -26); }
  ctx.stroke();
  // Head, ears, face
  ctx.fillStyle = '#f6d2b5';
  ctx.beginPath(); ctx.arc(0, -46, 8, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-7, -47); ctx.lineTo(-12, -51); ctx.lineTo(-7, -44); ctx.fill();
  ctx.beginPath(); ctx.moveTo(7, -47); ctx.lineTo(12, -51); ctx.lineTo(7, -44); ctx.fill();
  ctx.fillStyle = '#1d140c';
  if (elf.dying) { ctx.font = '700 6px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('x', 3, -45); }
  else { ctx.beginPath(); ctx.arc(3, -47, 1.2, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = '#8a3a2a'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(2, -44, 3, 0.2, Math.PI - 0.6); ctx.stroke();
  ctx.fillStyle = '#f29a9a';
  ctx.beginPath(); ctx.arc(5.5, -44, 1.5, 0, Math.PI * 2); ctx.fill();
  // Santa hat, streaming straight back when he's flying along
  const flap = fast ? 3 + Math.sin(time * 30) * 1.5 : moving ? Math.sin(t * 0.5) * 2 : -3;
  const tip = fast ? -24 : -18;
  ctx.fillStyle = '#e23c45';
  ctx.beginPath(); ctx.moveTo(-8, -52); ctx.quadraticCurveTo(-4, -64, tip, -60 + flap); ctx.lineTo(tip + 1, -57 + flap); ctx.quadraticCurveTo(0, -60, 8, -52); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(-9, -54, 18, 4);
  ctx.beginPath(); ctx.arc(tip - 1, -58 + flap, 3, 0, Math.PI * 2); ctx.fill();
  // Carrying Santa's goon bags over his shoulder, piled up
  elf.bags.forEach((_, k) => { ctx.save(); ctx.translate(-8 - k * 3, -30 - k * 9); ctx.rotate(-0.5); drawGoonBag(0, 0, 0.75); ctx.restore(); });
  ctx.restore();
}

function drawPop(p) {
  ctx.globalAlpha = Math.max(0, Math.min(1, (1.4 - p.t) * 3));
  ctx.font = '800 12px "Bricolage Grotesque Variable", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(8,19,32,0.85)';
  ctx.strokeText(p.text, p.x, p.y - p.t * 20);
  ctx.fillStyle = '#ffcf5a';
  ctx.fillText(p.text, p.x, p.y - p.t * 20);
  ctx.globalAlpha = 1;
}

// For poking at in the console while testing locally
if (DEV) window.dashDebug = { get elf() { return elf; }, get level() { return L; }, get state() { return state; }, get falls() { return falls; }, get pickups() { return pickups; } };

new ResizeObserver(resize).observe(stage);
// Start on the first level not yet finished with three stars
const firstOpen = LEVELS.findIndex((_, i) => unlocked(i) && !(best[i]?.stars >= 3));
setUp(firstOpen === -1 ? 0 : firstOpen);
showStart();
resize();
