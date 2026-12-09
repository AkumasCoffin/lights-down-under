# Lights Down Under

A community map of Christmas light displays across Australia. People drop a pin on their house, add a photo, and a moderator approves it before it appears on the map.

Live at **https://ldu.forcequit.xyz**. The app is a single Node.js process (Fastify + SQLite) running behind a Cloudflare tunnel.

## How it fits together

```
visitor ──https──▶ Cloudflare ──tunnel──▶ cloudflared ──http──▶ 127.0.0.1:3000 (node)
                                                                  │
                                                     data/ldu.db  │  data/uploads/*.avif|webp
```

| Path | What it is |
|---|---|
| `server/` | API, auth, image processing, geocoding |
| `public/` | The map (`/`) and moderation page (`/admin`), plain HTML/CSS/JS, no build step |
| `scripts/` | `user.js` (manage accounts), `backup.js`, `make-og.js`, `seed-demo.js` |
| `data/` | Database + photos. **This is the only thing you need to back up.** Created on first run. |

### Photos
Every upload is decoded and re-encoded by [sharp](https://sharp.pixelplumbing.com/), which rejects anything that isn't a real image and strips all metadata (including GPS location). Each photo is stored at three sizes, in AVIF with a WebP fallback:

| Size | Used for | Loads |
|---|---|---|
| `sq` 160×160 | list rows | when the row scrolls into view |
| `preview` 720px | detail panel, moderation cards | when a display is opened |
| `full` 1600px | lightbox | only when someone taps the photo |

A ~150-byte blurred placeholder is stored with each display, so something shows instantly while the real image loads. Big phone photos are also shrunk in the browser before upload, which saves people's mobile data.

### Accounts and security
- There's no public sign-up. Accounts are created on the server (`npm run user`) or by an owner on the **Accounts** tab of `/admin`.
- **Owners** can moderate and manage accounts. **Moderators** can only moderate.
- Passwords are hashed with scrypt. Sessions are random tokens stored hashed in SQLite, sent as `httpOnly; Secure; SameSite=Strict` cookies.
- Every write request must come from the site's own origin. Logins, submissions, reports and search are rate-limited per visitor IP, using `CF-Connecting-IP` from Cloudflare.
- Public submissions are protected by Cloudflare Turnstile.
- A strict Content-Security-Policy is set, and all user text is rendered as text, never as HTML.

### Seasons
Displays belong to a season (Christmas 2026 runs from July 2026 to June 2027). The public map only shows the current season, so last year's houses don't linger. In `/admin`, pick an old season and use **Put on this season's map** to bring a returning display back.

---

## Deploying to a fresh server

### Quick install (Debian/Ubuntu)

As root on the server:

```bash
curl -fsSL https://raw.githubusercontent.com/AkumasCoffin/lights-down-under/main/deploy/install.sh | bash
```

It installs git if needed and uses the server's Node if it's 22.13 or newer. If it's older, it leaves that Node alone for your other apps and puts an official Node 24 build in `/opt/ldu/node` for this app only. It then creates the `ldu` system user the app runs as, clones the app to `/opt/ldu/app`, generates `.env`, starts the app under pm2 (as the `ldu` user, installing pm2 if needed), adds a nightly backup, and asks you to create the first owner account. Then point your Cloudflare tunnel at it (step 5 below).

**To update,** run the same command again. It pulls the latest code, reinstalls dependencies and reloads the app in pm2. Your `.env`, database and photos are left alone.

> **Why a separate `ldu` user?** The app handles uploads from the public internet. Running it as a no-login user means a bug in it, or in the image decoder, can't touch the rest of the server. The code is owned by root and only readable by `ldu`; the app can write only to `data/` and read `.env`, so it can't change its own code or the pm2 config root runs. pm2 starts it as that user via `uid`/`gid` in `ecosystem.config.cjs` (set `LDU_USER` when running pm2 if you used a different user name).

The manual steps below do the same thing by hand.

### 1. Install Node and the app

```bash
# Debian/Ubuntu: Node 22.13+ and git. If your distro's Node is older and other apps
# depend on it, use the quick install above instead: it gives this app its own Node.
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt-get install -y nodejs git

useradd --system --create-home --home-dir /opt/ldu --shell /usr/sbin/nologin ldu
git clone https://github.com/AkumasCoffin/lights-down-under.git /opt/ldu/app   # as root: the app can't edit its code
cd /opt/ldu/app
npm ci --omit=dev
mkdir -p data && chown -R ldu:ldu data && chmod 750 data
```

### 2. Configure

```bash
cp .env.example .env && chown root:ldu .env && chmod 640 .env
nano .env
```

Set at least:
- `IP_HASH_SALT`: generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET`: Cloudflare dashboard → Turnstile → Add widget → hostname `ldu.forcequit.xyz`
- Map tiles, see below

### 3. Create your owner account

```bash
runuser -u ldu -- npm run user -- add you@example.com --owner
```
It asks for a password (at least 10 characters). Other commands: `reset <email>`, `remove <email>`, `list`.

### 4. Run it with pm2

```bash
npm install -g pm2          # if you don't have it
cd /opt/ldu/app
pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save
pm2 startup                 # once per server, so pm2 comes back after a reboot
```

`ecosystem.config.cjs` runs the app as the `ldu` user even though pm2 itself runs as root, so it sits in your normal `pm2 list` with everything else. Logs: `pm2 logs ldu`.

### 5. Point the Cloudflare tunnel at it

In `/etc/cloudflared/config.yml`, add an ingress rule **above** the catch-all:

```yaml
ingress:
  - hostname: ldu.forcequit.xyz
    service: http://127.0.0.1:3000
  # ...your other hostnames...
  - service: http_status:404
```

```bash
cloudflared tunnel route dns <tunnel-name> ldu.forcequit.xyz
sudo systemctl restart cloudflared
```

If you manage the tunnel from the Zero Trust dashboard instead: **Networks → Tunnels → your tunnel → Public hostname → Add**, with subdomain `ldu`, domain `forcequit.xyz`, and service `HTTP 127.0.0.1:3000`.

> The app reads each visitor's IP from the `CF-Connecting-IP` header for rate limiting, but only believes it from addresses in `TRUSTED_PROXIES` (default: this machine).

**If cloudflared runs on a different machine**, the app has to listen on the network instead of only on itself. In `/opt/ldu/app/.env`:

```
HOST=0.0.0.0                       # or this server's LAN IP
TRUSTED_PROXIES=192.168.1.20       # the cloudflared machine's IP
```

Then `pm2 restart ldu`, point the tunnel at `http://<this server's LAN IP>:3000`, and allow only the cloudflared machine to reach the port, e.g. `ufw allow from 192.168.1.20 to any port 3000 proto tcp` (and no general allow for 3000). Without `TRUSTED_PROXIES`, every visitor would share the tunnel machine's IP and one rate limit; the app logs a warning if that happens.

### 6. Backups

The install script sets up a nightly (3am) database snapshot into `data/backups/`, keeping the last 14. To do it by hand:

```bash
echo '0 3 * * * ldu cd /opt/ldu/app && /usr/bin/node scripts/backup.js >/dev/null' > /etc/cron.d/ldu-backup
```
Copy `data/backups/` and `data/uploads/` off the server with whatever you already use (rsync, restic, etc.).

### Updating

Run the install command again. By hand: `cd /opt/ldu/app && git pull && npm ci --omit=dev && pm2 reload ldu`.
Database changes run automatically on startup.

---

## Photo storage (Cloudflare R2)

Photos are stored in `data/uploads` and served by the app unless R2 is set up. With R2, uploads go to your bucket and visitors load them straight from its custom domain, so they never touch your server.

1. In the Cloudflare dashboard, open the bucket → **Settings → Custom Domains** and connect `media.ldu.forcequit.xyz`.
2. **R2 → Manage API tokens → Create API token**: permission **Object Read & Write**, limited to that bucket. Note the access key ID, the secret, and your account ID.
3. Add to `/opt/ldu/app/.env`:
   ```
   R2_ACCOUNT_ID=…
   R2_ACCESS_KEY_ID=…
   R2_SECRET_ACCESS_KEY=…
   R2_BUCKET=your-bucket-name
   MEDIA_URL=https://media.ldu.forcequit.xyz
   ```
4. Run the install script again (or `runuser -u ldu -- npm run media:sync` and `pm2 restart ldu`). It copies existing photos into the bucket, skipping any already there. The local copies stay in `data/uploads` until you delete them.

Each photo is already stored at three sizes in AVIF and WebP when it's uploaded, so Cloudflare Images / image transformations aren't needed. Files are uploaded with a one-year immutable cache header.

## Owner edit links (email)

Owners can leave an email on the last step of the add form. They get a private link straight away, and again when the display is approved, to change hours, dates, photo and details, or take the display down. No accounts.

- The link is `/edit/#d=<id>&t=<token>`. The token is a keyed hash of the display ID and a random nonce; only the nonce is stored. It's after `#`, so it never reaches the server, Cloudflare's logs, or other sites as a referrer; the edit page sends it in an `X-Edit-Token` header.
- Changes to a live display go live straight away and also appear under **Edited by owner** in moderation, so a swapped photo gets a look. **Looks fine** clears it.
- Lost the email? The edit page has a "send it again" form; it always gives the same answer, so it can't be used to check which addresses have displays.
- Emails are never shown anywhere.

To turn it on, add an SMTP account to `.env` (any provider: Resend, Brevo, Amazon SES, Postmark, Mailgun…) and `pm2 restart ldu`:

```
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=…
SMTP_PASS=…
MAIL_FROM=Lights Down Under <lights@ldu.forcequit.xyz>
```

Set up SPF/DKIM for the sending domain with your provider, or the emails will land in spam.

## Light streets

Streets where lots of houses are lit up show on the map as a string of lights along the street, and get a "Light streets" section on their suburb page.

- **Automatic:** once 3 approved displays share a street (house numbers ignored, "St" = "Street"), it becomes a light street. It goes away again if they drop below 3.
- **Marked by a moderator:** in moderation, **Light streets** → enter the street, suburb and state, and an optional note ("Both sides", "Best after 9pm"). Its shape comes from OpenStreetMap, and only a street in that exact suburb counts. If OpenStreetMap doesn't have the street, paste coordinates from Google Maps instead.
- **A list at once:** put the streets in a text file (see `scripts/streets/greystanes-2026.txt` for the format) and run, on the server:

  ```
  cd /opt/ldu/app && runuser -u ldu -- /opt/ldu/node/bin/node scripts/add-streets.js scripts/streets/greystanes-2026.txt
  ```

  It tries each listed suburb in turn, skips streets already marked, and lists any it couldn't find. Lookups go one per second (OpenStreetMap's rule), so a list of 35 takes a minute or two.

Light streets are per season, like displays; an earlier season's marked streets can be put back on the map from moderation.

## Lights trail

Visitors add displays and light streets (up to 10) to a trail from their panels. The trail panel puts them in the shortest order (exact, from where they are if they allow it), shows straight-line distances, and opens the whole route in Google Maps. Apple Maps links only take one stop, so each stop has its own directions button. Trails are kept on the device and can be shared as `/?trail=d12.s3.d40`.

## Owner stats and yard signs

The owner's edit page shows, for this week and this Christmas: how many people opened the display, said they'd been, rated it, and scanned its yard sign. Views are counted once per connection per display per day, and only daily totals are stored.

**Make my yard sign** shows an A4 sign with a QR code (`/qr/<id>.svg`) to print. Scanning it opens the display with a "tap the stars" prompt and counts as a scan.

## Sharing, suburb pages and search engines

- **Share previews:** `/?d=123` is served with that display's title, description and a 1200×630 JPEG of its photo (`/og/123.jpg`, made on first request and cached in `data/og/`), so links posted on Facebook show the display itself. Facebook caches previews; if one looks stale, use its [Sharing Debugger](https://developers.facebook.com/tools/debug/) to refresh it.
- **State and suburb pages:** `/nsw`, `/nsw/tamworth` and so on are plain HTML pages listing that area's displays, ranked by visitors' ratings, with addresses, hours and links back to the map. Pages for suburbs that had displays in earlier seasons stay up.
- `/sitemap.xml` lists them all, and `/robots.txt` points to it. Submit the sitemap in Google Search Console once the site has some displays.

## Map tiles

By default the map uses OpenStreetMap's standard tiles, darkened in CSS. That's fine for testing, but OSM's [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) isn't meant for a busy public app. Before launch, switch to a provider built for app traffic. **Stadia Maps** is free for non-commercial sites:

1. Create a free account at stadiamaps.com, then add `ldu.forcequit.xyz` under **Authentication** (domain-based, so no key goes in the page).
2. In `.env`:
   ```
   TILE_URL=https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png
   TILE_ATTRIBUTION=&copy; <a href="https://stadiamaps.com/">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>
   TILE_STYLE=tint
   TILE_MAX_ZOOM=20
   ```
3. `pm2 reload ldu --update-env`. The Content-Security-Policy updates itself to allow the tile host.

Address search uses OSM's Nominatim through the server. Results are cached for 30 days and requests are throttled to Nominatim's limit of 1 per second.

---

## Local development

```bash
npm install
npm test                                       # API tests (isolated temp data folder)
DATA_DIR=./data-dev node scripts/seed-demo.js  # sample displays around Australia
DATA_DIR=./data-dev npm run user -- add you@example.com --owner
DATA_DIR=./data-dev npm run dev                # http://localhost:3000, restarts on change
```
Turnstile is skipped when its keys aren't set. `npm run og` regenerates the link-preview image.

## API

| Method | Path | Who |
|---|---|---|
| GET | `/api/config` | public |
| GET | `/api/displays`, `/api/displays/:id` | public (approved, current season) |
| POST | `/api/displays` (multipart, see below) | public, 6/hour |
| POST | `/api/displays/:id/report` `{reason, note}` | public, 10/hour |
| GET | `/api/geocode?q=` | public, 30/min |
| POST | `/api/auth/login`, `/api/auth/logout`, `/api/auth/password` · GET `/api/auth/me` | — |
| GET | `/api/admin/summary`, `/api/admin/displays?view=pending\|reported\|approved\|rejected&season=` | signed in |
| PATCH / DELETE | `/api/admin/displays/:id` | signed in |
| GET / POST / DELETE | `/api/admin/users` | owners |
| GET | `/api/mine` | the visitor's own ratings and "I've been" visits this season |
| POST / DELETE | `/api/displays/:id/visit` | public, 60/hour; one per visitor per display |
| GET | `/api/reverse?lat=&lng=` | public, 30/min; street address at a point |
| GET / POST / DELETE | `/api/edit/:id` (header `X-Edit-Token`) | owner with an edit link |
| GET | `/api/edit/:id/stats` (header `X-Edit-Token`) | owner with an edit link |
| GET | `/api/streets`, `/api/streets/:id` | public; light streets this season |
| GET / POST | `/api/admin/streets` | moderators; POST `{name, suburb, state, note?, lat?, lng?}` |
| PATCH / DELETE | `/api/admin/streets/:id` | moderators; PATCH `{note?, relist?}` |
| GET | `/qr/:id.svg` | public; the yard sign's QR code |
| POST | `/api/edit/resend` `{email}` | public, 4/hour |
| POST | `/api/displays/:id/rating` `{stars: 1-5}` | public, 40/hour; one per visitor per display, can be changed |
| GET | `/api/leaderboard?state=&suburb=` | public, top 25 this season |

### Ratings and the leaderboard

Visitors don't sign in, so each browser gets an anonymous random cookie (`ldu_voter`, stored only as a keyed hash). One rating per cookie per display per season, which the visitor can change. Clearing cookies gets another vote, so each internet connection can add at most 3 ratings to a display (enough for a household). Owners can't rate a display they submitted from the same connection.

The leaderboard ranks by a weighted average: every display starts with 3 imaginary 3.5-star votes, so a single 5-star rating can't beat a display with dozens of 4.8s. Ratings reset each season.

### Submitting a display

The add form is five short steps. Its fields go to `POST /api/displays` as multipart form data:

| Field | Required | Notes |
| --- | --- | --- |
| `title` | yes | 3–80 characters |
| `relationship` | yes | `owner` (my display) or `visitor` (one I visited) |
| `street`, `suburb`, `state` | yes | street must include a house number (`12 Smith St`, `3/45 Smith St`, `Lot 7 Gum Rd`) |
| `postcode` | | 4 digits; filled from the map if left blank |
| `lat`, `lng` | yes | the pin; must be in Australia |
| `displayType` | yes | `footpath`, `walk_in` or `light_show` |
| `features` | | JSON array of keys from `/api/config` → `form.features`; unknown keys are dropped |
| `radioFreq` | | FM, 87.5–108 |
| `startDate`, `endDate` | | `YYYY-MM-DD` |
| `lightsOn`, `lightsOff` | | `HH:MM` local time at the display; off can be after midnight |
| `theme`, `favouriteDetail`, `accessibility`, `parking` | | short text |
| `yearsRunning`, `setupTime` | | owners only; ignored for visitors |
| `description` | | free text, up to 600 characters |
| `ownerEmail` | | owners only, when email is set up; they're sent an edit link |
| `photo` | yes | JPEG, PNG, WebP, HEIC… |
| `cf-turnstile-response` | when Turnstile is on | |

The labels for every choice come from `/api/config` (`form.relationships`, `form.displayTypes`, `form.features`, `form.states`), so the form and the server can't drift apart. The map shows "On now" using the display's own state timezone.
