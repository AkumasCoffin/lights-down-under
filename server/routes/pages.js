// Server-rendered HTML: share previews for display links, state and suburb pages, sitemap.
//
// Facebook, Google and friends don't run JavaScript, so anything they need to see (a display's
// title and photo when its link is shared, the list of displays in a suburb) is rendered here.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { db } from '../db.js';
import { config, root, currentSeason } from '../config.js';
import { photoUrls, fileName } from '../images.js';
import { storage } from '../storage.js';
import { DISPLAY_TYPES, STATES, detailsFromRow } from '../fields.js';
import { rankedDisplays, averageOf, ratingSummaries, visitCounts } from './ratings.js';
import { listStreets } from '../streets.js';
import { privacyBody, termsBody } from '../legal.js';
import { hoursText, datesText, addressText, slugify, areaPath } from '../../public/js/format.js';

export const STATE_NAMES = {
  NSW: 'New South Wales', VIC: 'Victoria', QLD: 'Queensland', WA: 'Western Australia',
  SA: 'South Australia', TAS: 'Tasmania', ACT: 'the ACT', NT: 'the Northern Territory',
};
const STATE_PARAM = `:state(^(?:${STATES.map((s) => s.toLowerCase()).join('|')})$)`;

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const abs = (p) => `${config.publicUrl}${p}`;
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`;
const ogDir = path.join(config.dataDir, 'og');

// ---------------------------------------------------------------------------
// The map page, with share tags for ?d= links

let indexTemplate;
async function indexHtml() {
  if (!indexTemplate || !config.isProd) indexTemplate = await fs.readFile(path.join(root, 'public', 'index.html'), 'utf8');
  return indexTemplate;
}

function setMeta(html, attr, key, value) {
  // Function replacements throughout: a string replacement would treat "$'" or "$&" in a
  // display's title as a pattern and splice other parts of the page into the tag.
  const re = new RegExp(`(<meta ${attr}="${key}" content=")[^"]*(">)`);
  return re.test(html)
    ? html.replace(re, (_, open, close) => `${open}${esc(value)}${close}`)
    : html.replace('</head>', () => `  <meta ${attr}="${key}" content="${esc(value)}">\n</head>`);
}

function shareDescription(row) {
  const d = detailsFromRow(row);
  const parts = [
    [DISPLAY_TYPES[d.displayType]?.label, [row.suburb, row.state].filter(Boolean).join(', ')].filter(Boolean).join(' in '),
    hoursText(d),
    datesText(d),
  ].filter(Boolean);
  return `${parts.join('. ')}. Find it on Lights Down Under, the map of Christmas light displays across Australia.`;
}

async function renderIndex(request) {
  let html = await indexHtml();
  html = html.replaceAll('https://ldu.forcequit.xyz', config.publicUrl);
  const id = Number(request.query?.d);
  if (!Number.isInteger(id) || id <= 0) return html;
  const row = db.prepare(`SELECT * FROM displays WHERE id = ? AND status = 'approved' AND season = ?`).get(id, currentSeason());
  if (!row) return html;

  const title = `${row.title} · Christmas lights in ${row.suburb || STATE_NAMES[row.state] || 'Australia'}`;
  const description = shareDescription(row);
  const url = abs(`/?d=${row.id}`);
  html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(`${row.title} · Lights Down Under`)}</title>`);
  html = html.replace(/<link rel="canonical" href="[^"]*">/, () => `<link rel="canonical" href="${esc(url)}">`);
  html = setMeta(html, 'name', 'description', description);
  html = setMeta(html, 'property', 'og:type', 'article');
  html = setMeta(html, 'property', 'og:url', url);
  html = setMeta(html, 'property', 'og:title', title);
  html = setMeta(html, 'property', 'og:description', description);
  if (row.photo) {
    html = setMeta(html, 'property', 'og:image', abs(`/og/${row.id}.jpg?v=${row.photo.slice(0, 8)}`));
    html = setMeta(html, 'property', 'og:image:alt', `Christmas lights at ${row.title}`);
  }
  return html;
}

// ---------------------------------------------------------------------------
// Share images: 1200×630 JPEG crops of the display's photo (Facebook's preferred size and format).

const making = new Map();
/** Concurrent first requests for the same image share one generation. */
function shareImage(row) {
  const key = `${row.id}-${row.photo}`;
  if (!making.has(key)) making.set(key, makeShareImage(row).finally(() => making.delete(key)));
  return making.get(key);
}

async function makeShareImage(row) {
  const file = path.join(ogDir, `${row.id}-${row.photo}.jpg`);
  try {
    return await fs.readFile(file);
  } catch {
    // not made yet
  }
  const source = await storage.get(fileName(row.photo, 'full', 'webp'));
  if (!source) return null;
  const jpg = await sharp(source)
    .resize({ width: 1200, height: 630, fit: 'cover', position: 'attention' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
  await fs.mkdir(ogDir, { recursive: true });
  // Write then rename, so a reader never sees half a file; then drop images of older photos.
  await fs.writeFile(`${file}.tmp`, jpg);
  await fs.rename(`${file}.tmp`, file);
  for (const old of await fs.readdir(ogDir)) {
    if (old.startsWith(`${row.id}-`) && old !== path.basename(file)) await fs.rm(path.join(ogDir, old), { force: true });
  }
  return jpg;
}

// ---------------------------------------------------------------------------
// State and suburb pages

function layout({ title, description, canonical, body, ogImage }) {
  return `<!DOCTYPE html>
<html lang="en-AU">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="theme-color" content="#0f2230">
  <link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
  <link rel="canonical" href="${esc(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:site_name" content="Lights Down Under">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${esc(ogImage || abs('/assets/og.png'))}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preload" href="/vendor/fonts/files/bricolage-grotesque-latin-standard-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/vendor/fonts/standard.css">
  <link rel="stylesheet" href="/css/base.css">
  <link rel="stylesheet" href="/css/photo.css">
  <link rel="stylesheet" href="/css/pages.css">
  <script type="module" src="/js/page.js"></script>
</head>
<body class="page">
  <header class="page-top">
    <div class="brand">
      <a class="wordmark" href="/">Lights Down Under</a>
      <span class="maker"><span class="maker-dash">- </span>Forcequit</span>
    </div>
    <a class="btn near-me discord-btn" href="https://discord.forcequit.xyz" target="_blank" rel="noopener" aria-label="Join the Discord">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M9 10.5h.01M15 10.5h.01"/></svg><span class="near-me-label">Discord</span>
    </a>
    <a class="btn btn-primary" href="/">Open the map</a>
    <div class="festoon" id="festoon" aria-hidden="true"></div>
  </header>
  <main class="page-main">
${body}
  </main>
  <footer class="page-foot">
    <p>Lights Down Under is a free map of Christmas light displays across Australia. <a href="/">Add your lights</a> so people can find them.</p>
    <p class="foot-links"><a href="/terms">Terms of use</a> <a href="/privacy">Privacy policy</a></p>
  </footer>
</body>
</html>`;
}

function picture(row, alt) {
  const p = photoUrls(row);
  if (!p) return '';
  const placeholder = /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(p.placeholder || '') ? ` style="background-image:url(&quot;${p.placeholder}&quot;)"` : '';
  return `<div class="photo photo--preview is-loaded"${placeholder}><picture>
        <source srcset="${esc(p.preview.avif)}" type="image/avif">
        <img src="${esc(p.preview.webp)}" alt="${esc(alt)}" width="${p.width || 720}" height="${p.height || 480}" loading="lazy" decoding="async">
      </picture></div>`;
}

function displayCard(row, { rank, rating, visits }) {
  const d = detailsFromRow(row);
  const lines = [DISPLAY_TYPES[d.displayType]?.label, hoursText(d), datesText(d)].filter(Boolean);
  const stats = [
    rating?.count ? `<span class="stat-rating"><span aria-hidden="true">★</span> ${rating.avg.toFixed(1)} from ${plural(rating.count, 'rating')}</span>` : '',
    visits ? `<span>${plural(visits, 'person has', 'people have')} been</span>` : '',
  ].filter(Boolean);
  return `<li class="card">
      <a class="card-photo" href="/?d=${row.id}" tabindex="-1" aria-hidden="true">${picture(row, '')}</a>
      <div class="card-body">
        ${rank ? `<span class="rank rank-${Math.min(rank, 4)}" aria-label="Number ${rank}">${rank}</span>` : ''}
        <h3><a href="/?d=${row.id}">${esc(row.title)}</a></h3>
        <p class="card-address">${esc(addressText({ street: row.street, suburb: row.suburb, state: row.state, postcode: row.postcode }))}</p>
        ${lines.map((l) => `<p>${esc(l)}</p>`).join('\n        ')}
        ${stats.length ? `<p class="card-stats">${stats.join('')}</p>` : ''}
        <p class="card-actions"><a class="btn" href="/?d=${row.id}">Open on the map</a></p>
      </div>
    </li>`;
}

/** Suburbs in one state with approved displays or light streets this season. */
function suburbsIn(state, season) {
  const rows = db.prepare(`
    SELECT suburb, COUNT(*) AS n FROM displays
    WHERE status = 'approved' AND season = ? AND state = ? AND suburb IS NOT NULL AND suburb != ''
    GROUP BY lower(suburb) ORDER BY n DESC, suburb
  `).all(season, state);
  const bySlug = new Map(rows.map((r) => [slugify(r.suburb), { name: r.suburb, slug: slugify(r.suburb), count: r.n, streets: 0 }]));
  for (const s of listStreets(season)) {
    if (s.state !== state) continue;
    const slug = slugify(s.suburb);
    if (!bySlug.has(slug)) bySlug.set(slug, { name: s.suburb, slug, count: 0, streets: 0 });
    bySlug.get(slug).streets++;
  }
  return [...bySlug.values()].sort((a, b) => (b.count + b.streets) - (a.count + a.streets) || a.name.localeCompare(b.name));
}

/** "4 displays", "3 light streets", or both. */
const areaCount = (s) => [s.count ? plural(s.count, 'display') : '', s.streets ? plural(s.streets, 'light street') : ''].filter(Boolean).join(', ');

/** Finds the suburb name for a slug, this season or any earlier one (so old pages don't vanish). */
function suburbForSlug(state, slug) {
  const names = db.prepare(`
    SELECT suburb FROM (
      SELECT suburb, season FROM displays WHERE status = 'approved' AND state = ? AND suburb IS NOT NULL
      UNION ALL SELECT suburb, season FROM streets WHERE state = ?
    ) ORDER BY season DESC
  `).all(state, state);
  return names.map((r) => r.suburb).find((name) => slugify(name) === slug) || null;
}

function streetList(streets) {
  return `<ul class="street-list">
    ${streets.map((s) => `<li>
      <a href="/?s=${s.id}"><strong>${esc(s.name)}</strong></a>
      ${s.note ? `<span>${esc(s.note)}</span>` : ''}
      ${s.displayIds.length ? `<span class="street-count">${plural(s.displayIds.length, 'display')} listed</span>` : ''}
    </li>`).join('\n    ')}
    </ul>`;
}

function cardsFor(rows, season, { ranked }) {
  const ratings = ratingSummaries(season);
  const visits = visitCounts(season);
  return rows.map((row, i) => displayCard(row, {
    rank: ranked ? i + 1 : null,
    rating: ranked ? { avg: averageOf(row), count: row.rating_count } : ratings.get(row.id),
    visits: visits.get(row.id) || 0,
  })).join('\n    ');
}

function suburbPage(state, suburb) {
  const season = currentSeason();
  const ranked = rankedDisplays({ state, suburb, limit: 100 }, season);
  const rankedIds = new Set(ranked.map((r) => r.id));
  const others = db.prepare(`
    SELECT * FROM displays WHERE status = 'approved' AND season = ? AND state = ? AND lower(suburb) = lower(?)
    ORDER BY created_at DESC
  `).all(season, state, suburb).filter((r) => !rankedIds.has(r.id));
  const total = ranked.length + others.length;
  const streets = listStreets(season).filter((s) => s.state === state && s.suburb.toLowerCase() === suburb.toLowerCase());
  const nearby = suburbsIn(state, season).filter((s) => s.slug !== slugify(suburb)).slice(0, 12);
  const where = `${suburb}, ${state}`;

  const title = `Christmas lights in ${suburb} ${season} · Lights Down Under`;
  const description = total
    ? `${plural(total, 'Christmas light display')} in ${where} this year, ranked by visitors. Addresses, viewing hours and what you'll find at each house.`
    : `Christmas light displays in ${where}. None are on the map yet this year; add yours.`;
  const body = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Map</a> <span aria-hidden="true">/</span> <a href="${areaPath(state)}">${esc(STATE_NAMES[state])}</a></nav>
    <h1>Christmas lights in ${esc(suburb)}</h1>
    <p class="lede">${total
      ? `${plural(total, 'display')} in ${esc(where)} this Christmas. ${ranked.length ? 'Ranked by visitors’ star ratings.' : 'None have been rated yet, so open one and give it some stars.'}`
      : streets.length
        ? `${plural(streets.length, 'street')} in ${esc(where)} where lots of houses are lit up this Christmas. No single houses are listed yet; if yours is lit up, <a href="/">add it</a>.`
        : `No displays in ${esc(where)} are on the map yet this Christmas. If your house is lit up, <a href="/">add it</a>.`}</p>
    ${streets.length ? `<section aria-labelledby="streets"><h2 id="streets">Light streets</h2>
    <p class="section-note">Streets where lots of houses are lit up. Drive or walk the whole street.</p>
    ${streetList(streets)}
    </section>` : ''}
    ${ranked.length ? `<section aria-labelledby="top"><h2 id="top">Top rated in ${esc(suburb)}</h2>
    <ol class="cards">
    ${cardsFor(ranked, season, { ranked: true })}
    </ol></section>` : ''}
    ${others.length ? `<section aria-labelledby="more"><h2 id="more">${ranked.length ? 'Not rated yet' : 'Displays'}</h2>
    <ul class="cards">
    ${cardsFor(others, season, { ranked: false })}
    </ul></section>` : ''}
    ${nearby.length ? `<section aria-labelledby="nearby"><h2 id="nearby">More in ${esc(STATE_NAMES[state])}</h2>
    <ul class="area-links">${nearby.map((s) => `<li><a href="${areaPath(state, s.name)}">${esc(s.name)}</a> <span>${areaCount(s)}</span></li>`).join('')}</ul></section>` : ''}`;
  return layout({ title, description, canonical: abs(areaPath(state, suburb)), body });
}

function statePage(state) {
  const season = currentSeason();
  const name = STATE_NAMES[state];
  const suburbs = suburbsIn(state, season);
  const total = suburbs.reduce((n, s) => n + s.count, 0);
  const streetTotal = suburbs.reduce((n, s) => n + s.streets, 0);
  const top = rankedDisplays({ state, limit: 10 }, season);
  const title = `Christmas lights in ${name.replace(/^the /, 'the ')} ${season} · Lights Down Under`;
  const description = total
    ? `${plural(total, 'Christmas light display')} across ${plural(suburbs.length, 'suburb')} in ${name} this year, with the top rated houses.`
    : `Christmas light displays in ${name}. None are on the map yet this year; add yours.`;
  const body = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Map</a></nav>
    <h1>Christmas lights in ${esc(name)}</h1>
    <p class="lede">${total || streetTotal ? `${[total ? plural(total, 'display') : '', streetTotal ? plural(streetTotal, 'light street') : ''].filter(Boolean).join(' and ')} in ${plural(suburbs.length, 'suburb', 'suburbs and towns')} this Christmas.` : `Nothing on the map in ${esc(name)} yet this Christmas. <a href="/">Add your lights</a>.`}</p>
    ${top.length ? `<section aria-labelledby="top"><h2 id="top">Top rated in ${esc(name)}</h2>
    <ol class="cards">
    ${cardsFor(top, season, { ranked: true })}
    </ol></section>` : ''}
    ${suburbs.length ? `<section aria-labelledby="areas"><h2 id="areas">By suburb and town</h2>
    <ul class="area-links">${suburbs.map((s) => `<li><a href="${areaPath(state, s.name)}">${esc(s.name)}</a> <span>${areaCount(s)}</span></li>`).join('')}</ul></section>` : ''}`;
  return layout({ title, description, canonical: abs(areaPath(state)), body });
}

// ---------------------------------------------------------------------------

// Pages are cheap to render and must match the CSS/JS they load, so browsers fetch them fresh
// each visit rather than pairing a cached page with updated styles (or the other way round).
const HTML_CACHE = 'no-cache';

export default async function pageRoutes(app) {
  const sendIndex = async (request, reply) => reply.type('text/html; charset=utf-8')
    .header('Cache-Control', HTML_CACHE)
    .send(await renderIndex(request));
  app.get('/', sendIndex);
  app.get('/index.html', sendIndex);

  // The Santa Tracker lives at /santa (its files are in public/santa/).
  let santaHtml;
  app.get('/santa', async (request, reply) => {
    if (!santaHtml || !config.isProd) santaHtml = await fs.readFile(path.join(root, 'public', 'santa', 'index.html'), 'utf8');
    return reply.type('text/html; charset=utf-8').header('Cache-Control', HTML_CACHE).send(santaHtml);
  });
  app.get('/santa/', async (request, reply) => reply.redirect(`/santa${request.url.slice('/santa/'.length)}`, 301));
  app.get('/santa/index.html', async (request, reply) => reply.redirect('/santa', 301));

  // The games: a page listing them at /games, and each game under it (files in public/games/).
  const gamePages = { '/games': 'index.html', '/games/street': 'street/index.html', '/games/dash': 'dash/index.html', '/games/firetruck': 'firetruck/index.html', '/games/leaderboard': 'leaderboard/index.html' };
  const gameHtml = new Map();
  for (const [url, file] of Object.entries(gamePages)) {
    app.get(url, async (request, reply) => {
      if (!gameHtml.has(url) || !config.isProd) gameHtml.set(url, await fs.readFile(path.join(root, 'public', 'games', ...file.split('/')), 'utf8'));
      return reply.type('text/html; charset=utf-8').header('Cache-Control', HTML_CACHE).send(gameHtml.get(url));
    });
    app.get(`${url}/`, async (request, reply) => reply.redirect(url, 301));
    app.get(`${url}/index.html`, async (request, reply) => reply.redirect(url, 301));
  }
  // The old Present Drop game was at /game: send its visitors to the games.
  for (const url of ['/game', '/game/', '/game/index.html']) app.get(url, async (request, reply) => reply.redirect('/games', 301));

  app.get('/og/:file', async (request, reply) => {
    const id = Number(/^(\d+)\.jpg$/.exec(request.params.file)?.[1]);
    const row = id && db.prepare(`SELECT id, photo FROM displays WHERE id = ? AND status = 'approved'`).get(id);
    if (!row?.photo) return reply.callNotFound();
    const jpg = await shareImage(row);
    if (!jpg) return reply.callNotFound();
    return reply.type('image/jpeg').header('Cache-Control', 'public, max-age=86400').send(jpg);
  });

  app.get(`/${STATE_PARAM}`, async (request, reply) => reply.type('text/html; charset=utf-8')
    .header('Cache-Control', HTML_CACHE)
    .send(statePage(request.params.state.toUpperCase())));

  app.get(`/${STATE_PARAM}/:suburb`, async (request, reply) => {
    const state = request.params.state.toUpperCase();
    const slug = String(request.params.suburb).toLowerCase();
    const suburb = suburbForSlug(state, slug);
    if (!suburb) return reply.callNotFound();
    if (slug !== request.params.suburb) return reply.redirect(areaPath(state, suburb), 301);
    return reply.type('text/html; charset=utf-8').header('Cache-Control', HTML_CACHE).send(suburbPage(state, suburb));
  });

  const legalPage = (title, description, pathname, body) => async (request, reply) => reply
    .type('text/html; charset=utf-8').header('Cache-Control', HTML_CACHE)
    .send(layout({ title: `${title} · Lights Down Under`, description, canonical: abs(pathname), body: body() }));
  app.get('/privacy', legalPage('Privacy policy', 'What Lights Down Under collects, why, and how to have it removed.', '/privacy', privacyBody));
  app.get('/terms', legalPage('Terms of use', 'The rules for using Lights Down Under, adding displays and visiting them.', '/terms', termsBody));

  app.get('/sitemap.xml', async (request, reply) => {
    const season = currentSeason();
    const urls = [abs('/'), abs('/santa'), abs('/games'), abs('/games/street'), abs('/games/dash'), abs('/games/firetruck'), abs('/games/leaderboard'), abs('/terms'), abs('/privacy')];
    for (const state of STATES) {
      const suburbs = suburbsIn(state, season);
      if (!suburbs.length) continue;
      urls.push(abs(areaPath(state)));
      for (const s of suburbs) urls.push(abs(areaPath(state, s.name)));
    }
    reply.type('application/xml').header('Cache-Control', 'public, max-age=3600');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`;
  });

  app.get('/robots.txt', async (request, reply) => reply.type('text/plain')
    .send(`User-agent: *\nDisallow: /admin/\nDisallow: /api/\nDisallow: /edit\nSitemap: ${abs('/sitemap.xml')}\n`));
}
