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

> **Why a separate `ldu` user?** The app handles uploads from the public internet. Running it as a no-login user means a bug in it, or in the image decoder, can only reach the app's own folder, not the rest of the server. pm2 starts it as that user via `uid`/`gid` in `ecosystem.config.cjs`.

The manual steps below do the same thing by hand.

### 1. Install Node and the app

```bash
# Debian/Ubuntu: Node 22.13+ and git. If your distro's Node is older and other apps
# depend on it, use the quick install above instead: it gives this app its own Node.
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt-get install -y nodejs git

useradd --system --create-home --home-dir /opt/ldu --shell /usr/sbin/nologin ldu
runuser -u ldu -- git clone https://github.com/AkumasCoffin/lights-down-under.git /opt/ldu/app
cd /opt/ldu/app
runuser -u ldu -- npm ci --omit=dev
```

### 2. Configure

```bash
runuser -u ldu -- cp .env.example .env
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

Run the install command again. By hand: `cd /opt/ldu/app && runuser -u ldu -- git pull && runuser -u ldu -- npm ci --omit=dev && pm2 reload ldu`.
Database changes run automatically on startup.

---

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
| `photo` | yes | JPEG, PNG, WebP, HEIC… |
| `cf-turnstile-response` | when Turnstile is on | |

The labels for every choice come from `/api/config` (`form.relationships`, `form.displayTypes`, `form.features`, `form.states`), so the form and the server can't drift apart. The map shows "On now" using the display's own state timezone.
