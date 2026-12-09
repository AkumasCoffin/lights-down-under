// Dev only: fills the database with sample approved displays so the map has something on it.
//   DATA_DIR=./data-dev node scripts/seed-demo.js
import sharp from 'sharp';
import { db } from '../server/db.js';
import { config, currentSeason } from '../server/config.js';
import { savePhoto } from '../server/images.js';

if (config.isProd) {
  console.error('Refusing to seed demo data with NODE_ENV=production.');
  process.exit(1);
}

const places = [
  ['Reindeer Paddock', 'Tamworth', 'NSW', -31.0905, 150.9291],
  ['Peel Street Sparkle', 'Tamworth', 'NSW', -31.0951, 150.9312],
  ['The Gingerbread Cottage', 'East Tamworth', 'NSW', -31.0862, 150.9421],
  ['Candy Cane Lane', 'Hillvue', 'NSW', -31.1082, 150.9104],
  ['Santa’s Workshop', 'Parramatta', 'NSW', -33.8148, 151.0017],
  ['Twelve Days Corner', 'Penrith', 'NSW', -33.7511, 150.6942],
  ['Bondi Baubles', 'Bondi', 'NSW', -33.8915, 151.2767],
  ['Star of Brunswick', 'Brunswick', 'VIC', -37.7667, 144.9613],
  ['Frosty’s Front Yard', 'Frankston', 'VIC', -38.1440, 145.1230],
  ['Lights on Logan', 'Logan Central', 'QLD', -27.6390, 153.1093],
  ['Tinsel Town', 'Toowoomba', 'QLD', -27.5598, 151.9507],
  ['Glenelg Glow', 'Glenelg', 'SA', -34.9800, 138.5150],
  ['Hobart Holly House', 'Sandy Bay', 'TAS', -42.9060, 147.3240],
  ['Freo Fairy Lights', 'Fremantle', 'WA', -32.0569, 115.7439],
  ['Darwin Dazzler', 'Nightcliff', 'NT', -12.3820, 130.8510],
  ['Canberra Carols', 'Kambah', 'ACT', -35.3830, 149.0590],
];
const palette = ['#ff5a5f', '#ffb547', '#4cd08a', '#5ab8ff', '#ff7bd5'];
const streets = ['Peel Street', 'Marius Street', 'Bourke Street', 'Kable Avenue', 'Gum Tree Road', 'Jacaranda Crescent', 'Banksia Way', 'Wattle Street'];
const types = ['footpath', 'walk_in', 'light_show'];
const featureSets = [['inflatables', 'house', 'yard'], ['music', 'effects', 'animated'], ['window', 'village', 'nativity'], ['workshop', 'santa', 'photo', 'charity'], ['tunnel', 'music', 'house']];
const themes = ['Classic Christmas', 'Aussie bush Christmas', 'Frozen', 'Candy land', null];

function demoDetails(i) {
  const type = types[i % 3];
  const features = featureSets[i % featureSets.length];
  const owner = i % 4 !== 0;
  return {
    relationship: owner ? 'owner' : 'visitor',
    street: `${(i * 7) % 90 + 2} ${streets[i % streets.length]}`,
    display_type: type,
    features: JSON.stringify(features),
    radio_freq: type === 'light_show' || features.includes('music') ? (87.6 + (i % 4) * 0.2).toFixed(1) : null,
    start_date: '2026-12-01',
    end_date: i % 2 ? '2026-12-31' : '2027-01-06',
    lights_on: i % 3 === 0 ? '19:30' : '20:00',
    lights_off: i % 2 ? '23:00' : '00:00',
    theme: themes[i % themes.length],
    setup_time: owner && i % 2 ? `${(i % 3) + 2} weekends` : null,
    years_running: owner ? (i % 12) + 1 : null,
    accessibility: i % 2 ? 'Flat footpath, pram friendly' : null,
    parking: i % 3 ? 'Street parking, gets busy after 8pm' : null,
    favourite_detail: i % 2 ? 'The singing reindeer on the roof' : null,
  };
}
function applyDetails(id, i) {
  const d = demoDetails(i);
  const cols = Object.keys(d);
  db.prepare(`UPDATE displays SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(d), id);
}

function demoPhotoSvg(i) {
  const dots = Array.from({ length: 140 }, (_, n) => {
    const x = (n * 97 + i * 31) % 1200;
    const y = 120 + ((n * 53 + i * 17) % 520) * (n % 2 ? 1 : 0.6);
    const c = palette[(n + i) % palette.length];
    return `<circle cx="${x}" cy="${y}" r="${4 + (n % 5)}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${14 + (n % 7)}" fill="${c}" opacity="0.25"/>`;
  }).join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1d2b"/><stop offset="1" stop-color="#1d3e4f"/></linearGradient></defs>
    <rect width="1200" height="800" fill="url(#g)"/>
    <path d="M150 700 L150 420 L420 260 L690 420 L690 700 Z" fill="#081620"/>
    <path d="M700 700 L700 470 L900 360 L1100 470 L1100 700 Z" fill="#0a1a26"/>
    ${dots}
  </svg>`);
}

const insert = db.prepare(`
  INSERT INTO displays (title, description, lat, lng, suburb, state, photo, photo_w, photo_h, photo_lqip, status, season, created_at, reviewed_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?)
`);

for (const [i, [title, suburb, state, lat, lng]] of places.entries()) {
  const jpeg = await sharp(demoPhotoSvg(i)).jpeg().toBuffer();
  const photo = await savePhoto(jpeg);
  const desc = i % 3 === 0 ? '' : 'On every night from 7:30pm until midnight. Music on 88.0 FM, gold coin donations go to the local hospital.';
  const { lastInsertRowid } = insert.run(title, desc, lat, lng, suburb, state, photo.id, photo.width, photo.height, photo.placeholder, currentSeason(), Date.now() - i * 3600e3, Date.now());
  applyDetails(Number(lastInsertRowid), i);
}
// A couple waiting for review.
for (const [title, suburb, state, lat, lng] of [['New one on Bridge St', 'West Tamworth', 'NSW', -31.0981, 150.9150], ['Uncle Rob’s Inflatables', 'Gungahlin', 'ACT', -35.1830, 149.1330]]) {
  const photo = await savePhoto(await sharp(demoPhotoSvg(9)).jpeg().toBuffer());
  const { lastInsertRowid } = db.prepare(`INSERT INTO displays (title, description, lat, lng, suburb, state, photo, photo_w, photo_h, photo_lqip, status, season, created_at)
    VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`).run(title, lat, lng, suburb, state, photo.id, photo.width, photo.height, photo.placeholder, currentSeason(), Date.now());
  applyDetails(Number(lastInsertRowid), lat > -32 ? 2 : 4);
}
// Some star ratings so the leaderboard has something on it.
const addRating = db.prepare(`INSERT INTO ratings (display_id, season, voter_hash, ip_hash, stars, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
for (const { id } of db.prepare(`SELECT id FROM displays WHERE status = 'approved'`).all()) {
  const votes = (id * 7) % 16;
  for (let v = 0; v < votes; v++) {
    const stars = Math.max(1, Math.min(5, 5 - ((id + v * 3) % 7 === 0 ? 2 : 0) - ((id * v) % 5 === 0 ? 1 : 0) - (id % 4 === 0 ? 1 : 0)));
    addRating.run(id, currentSeason(), `demo-voter-${id}-${v}`, `demo-ip-${v}`, stars, Date.now(), Date.now());
  }
}
// "I've been" visits.
const addVisit = db.prepare('INSERT INTO visits (display_id, season, voter_hash, ip_hash, created_at) VALUES (?, ?, ?, ?, ?)');
for (const { id } of db.prepare(`SELECT id FROM displays WHERE status = 'approved'`).all()) {
  for (let v = 0; v < (id * 13) % 40; v++) addVisit.run(id, currentSeason(), `demo-visitor-${id}-${v}`, `demo-ip-${v}`, Date.now());
}
// One display with an owner edit link, so the edit page can be tried locally.
const { editUrl, newNonce } = await import('../server/editlinks.js');
db.prepare(`UPDATE displays SET owner_email = 'owner@example.com', edit_nonce = ?, relationship = 'owner' WHERE id = 1`).run(newNonce());
console.log(`Edit link for display 1: ${editUrl(db.prepare('SELECT * FROM displays WHERE id = 1').get())}`);
console.log(`Seeded ${places.length + 2} demo displays into ${config.dataDir}`);
db.close();
