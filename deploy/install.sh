#!/usr/bin/env bash
# Lights Down Under – install or update on Debian/Ubuntu. Safe to run again: it updates in place.
#
#   curl -fsSL https://raw.githubusercontent.com/AkumasCoffin/lights-down-under/main/deploy/install.sh | sudo bash
#
# What it does:
#   1. Installs Node.js 24 and git if needed
#   2. Creates the "ldu" system user (no login) that the app runs as
#   3. Clones the app to /opt/ldu/app, or pulls the latest version
#   4. Installs dependencies
#   5. Creates .env on first run (generates the secret salt, asks for Turnstile keys)
#   6. Installs pm2 if needed, starts/reloads the app under pm2 (as the ldu user), adds a nightly backup
#   7. Asks you to create the first owner account if there isn't one
#
# Override defaults with env vars, e.g.  LDU_PORT=3005 bash install.sh
set -Eeuo pipefail

REPO="${LDU_REPO:-https://github.com/AkumasCoffin/lights-down-under.git}"
BRANCH="${LDU_BRANCH:-main}"
APP_USER="${LDU_USER:-ldu}"
BASE_DIR="${LDU_HOME:-/opt/ldu}"
APP_DIR="$BASE_DIR/app"
PORT="${LDU_PORT:-3000}"
PUBLIC_URL_DEFAULT="${LDU_PUBLIC_URL:-https://ldu.forcequit.xyz}"
SERVICE="ldu"
NODE_MAJOR=24

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
step() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '    \033[33m!\033[0m %s\n' "$*"; }
die()  { printf '\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }

# Prompts read from the terminal even when this script is piped in via curl | bash.
HAS_TTY=0
if [[ -r /dev/tty ]] && { : < /dev/tty; } 2>/dev/null; then HAS_TTY=1; fi
ask() { # ask "Question" default -> echoes answer
  local question=$1 default=${2-} answer=''
  if (( HAS_TTY )); then
    read -r -p "    $question${default:+ [$default]}: " answer < /dev/tty || true
  fi
  printf '%s' "${answer:-$default}"
}

as_app() { runuser -u "$APP_USER" -- env HOME="$BASE_DIR" "$@"; }

# Installer output goes to a log; if anything fails, show where and the end of the log.
LOG=/var/log/ldu-install.log
quiet() { "$@" < /dev/null >> "$LOG" 2>&1; }
on_error() {
  printf '
[31mError:[0m the step above failed (install.sh line %s). Last lines of %s:
' "$1" "$LOG" >&2
  tail -n 25 "$LOG" >&2 2>/dev/null || true
  exit 1
}

# Everything runs inside main(), which is only called on the last line. With `curl | bash`,
# bash reads the script from the pipe as it goes, and commands like apt-get can swallow the
# rest of it from stdin; wrapping it means the whole script is read before anything runs.
main() {
trap 'on_error $LINENO' ERR
: > "$LOG" 2>/dev/null || LOG=/dev/null

# ---------------------------------------------------------------------------
[[ $EUID -eq 0 ]] || die "Run this as root (e.g. with sudo)."
command -v apt-get >/dev/null || die "This script supports Debian/Ubuntu (apt) only. See the README for manual steps."

FRESH=1
[[ -d "$APP_DIR/.git" ]] && FRESH=0
if (( FRESH )); then bold "Installing Lights Down Under"; else bold "Updating Lights Down Under"; fi

# ---------------------------------------------------------------------------
step "Node.js and git"
node_ok() {
  command -v node >/dev/null && node -e '
    const [a, b] = process.versions.node.split(".").map(Number);
    process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)'
}
if ! command -v git >/dev/null || ! command -v curl >/dev/null; then
  echo "    Installing git and curl…"
  quiet apt-get update
  quiet env DEBIAN_FRONTEND=noninteractive apt-get install -y git curl ca-certificates
fi
if node_ok; then
  ok "Node $(node -v) already installed"
else
  echo "    Installing Node.js $NODE_MAJOR from NodeSource…"
  setup=$(mktemp)
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" -o "$setup"
  quiet bash "$setup"
  rm -f "$setup"
  quiet env DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
  node_ok || die "Node.js install failed."
  ok "Installed Node $(node -v)"
fi
NODE_BIN="$(command -v node)"

# ---------------------------------------------------------------------------
step "App user"
if id -u "$APP_USER" >/dev/null 2>&1; then
  ok "User '$APP_USER' exists"
else
  useradd --system --create-home --home-dir "$BASE_DIR" --shell /usr/sbin/nologin "$APP_USER"
  ok "Created system user '$APP_USER' (no login) with home $BASE_DIR"
fi
mkdir -p "$BASE_DIR"
chown "$APP_USER:$APP_USER" "$BASE_DIR"

# ---------------------------------------------------------------------------
step "Code"
cd "$BASE_DIR"   # somewhere the app user can read
if (( FRESH )); then
  as_app git clone --quiet --branch "$BRANCH" "$REPO" "$APP_DIR"
  ok "Cloned $REPO into $APP_DIR"
else
  before=$(as_app git -C "$APP_DIR" rev-parse --short HEAD)
  as_app git -C "$APP_DIR" pull --quiet --ff-only origin "$BRANCH" \
    || die "git pull failed. Someone may have edited files in $APP_DIR directly; check 'git -C $APP_DIR status'."
  after=$(as_app git -C "$APP_DIR" rev-parse --short HEAD)
  if [[ $before == "$after" ]]; then ok "Already up to date ($after)"; else ok "Updated $before → $after"; fi
fi
cd "$APP_DIR"

step "Dependencies"
quiet as_app npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error
ok "Installed"

# ---------------------------------------------------------------------------
step "Configuration (.env)"
if [[ -f .env ]]; then
  ok ".env exists, leaving it as is"
else
  public_url=$(ask "Public URL" "$PUBLIC_URL_DEFAULT")
  echo "    Cloudflare Turnstile keys (Cloudflare dashboard → Turnstile → Add widget)."
  echo "    Leave blank to add later; the public form has no spam check until you do."
  ts_site=$(ask "Turnstile site key" "")
  ts_secret=$(ask "Turnstile secret key" "")
  salt=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")

  cp .env.example .env
  set_env() { # set_env KEY VALUE  (replaces "KEY=..." line)
    local key=$1 value=$2
    value=${value//\\/\\\\}; value=${value//|/\\|}; value=${value//&/\\&}
    sed -i "s|^${key}=.*|${key}=${value}|" .env
  }
  set_env NODE_ENV production
  set_env PUBLIC_URL "$public_url"
  set_env HOST 127.0.0.1
  set_env PORT "$PORT"
  set_env IP_HASH_SALT "$salt"
  set_env TURNSTILE_SITE_KEY "$ts_site"
  set_env TURNSTILE_SECRET "$ts_secret"
  chown "$APP_USER:$APP_USER" .env
  chmod 600 .env
  ok "Wrote .env (secret salt generated, readable only by $APP_USER)"
fi
as_app mkdir -p data
PORT=$(grep -E '^PORT=' .env | cut -d= -f2 || true); PORT=${PORT:-3000}

# ---------------------------------------------------------------------------
step "pm2"
if command -v pm2 >/dev/null; then
  ok "pm2 $(pm2 -v 2>/dev/null | tail -1) already installed"
else
  quiet npm install -g pm2 --no-audit --no-fund --no-update-notifier --loglevel=error
  ok "Installed pm2 $(pm2 -v 2>/dev/null | tail -1)"
fi

# Clean up the systemd unit an earlier version of this script created, so two copies don't fight over the port.
if [[ -f /etc/systemd/system/$SERVICE.service ]]; then
  systemctl disable --now "$SERVICE" >/dev/null 2>&1 || true
  rm -f "/etc/systemd/system/$SERVICE.service"
  systemctl daemon-reload 2>/dev/null || true
  ok "Removed old systemd service"
fi

quiet env LDU_USER="$APP_USER" pm2 startOrReload ecosystem.config.cjs --update-env
quiet pm2 save

healthy=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/api/config" >/dev/null 2>&1; then healthy=1; break; fi
  sleep 0.5
done
if (( healthy )); then
  ok "Running as pm2 app 'ldu' (user $APP_USER) on 127.0.0.1:$PORT"
  ok "pm2 status ldu  /  pm2 logs ldu"
else
  warn "The app didn't respond on port $PORT. Recent logs:"
  pm2 logs ldu --lines 30 --nostream || true
  die "Fix the error above, then run this script again."
fi
if ! ls /etc/systemd/system/pm2-*.service >/dev/null 2>&1; then
  warn "pm2 isn't set to start on boot. Run 'pm2 startup' once, then 'pm2 save'."
fi

step "Nightly backup"
cat > /etc/cron.d/ldu-backup <<EOF
# Lights Down Under: consistent DB snapshot into $APP_DIR/data/backups (keeps 14)
0 3 * * * $APP_USER cd $APP_DIR && $NODE_BIN --disable-warning=ExperimentalWarning scripts/backup.js >/dev/null
EOF
ok "03:00 daily → $APP_DIR/data/backups (copy data/ off the server too)"

# ---------------------------------------------------------------------------
step "Owner account"
accounts=$(as_app "$NODE_BIN" --disable-warning=ExperimentalWarning scripts/user.js list)
if [[ $accounts == *'No accounts yet'* ]]; then
  if (( HAS_TTY )); then
    email=$(ask "Email for your owner account" "")
    if [[ -n $email ]]; then
      as_app "$NODE_BIN" --disable-warning=ExperimentalWarning scripts/user.js add "$email" --owner < /dev/tty
    else
      warn "Skipped. Create one later with: cd $APP_DIR && runuser -u $APP_USER -- npm run user -- add you@example.com --owner"
    fi
  else
    warn "No accounts yet. Create one with: cd $APP_DIR && runuser -u $APP_USER -- npm run user -- add you@example.com --owner"
  fi
else
  ok "Accounts already set up"
fi

# ---------------------------------------------------------------------------
if (( FRESH )); then
  host=$(grep -E '^PUBLIC_URL=' .env | cut -d= -f2 | sed -E 's#^https?://##; s#/.*##')
  step "Last step: point your Cloudflare tunnel at the app"
  cat <<EOF
    Config file (/etc/cloudflared/config.yml), add above the catch-all rule:

      - hostname: $host
        service: http://127.0.0.1:$PORT

    then:  cloudflared tunnel route dns <tunnel-name> $host && systemctl restart cloudflared

    Or in the Zero Trust dashboard: Networks → Tunnels → your tunnel → Public hostname → Add
      $host  →  HTTP  127.0.0.1:$PORT

    Before launch, also set up map tiles (README → "Map tiles").
EOF
fi

printf '\n'
bold "Done. To update later, run this script again."
}

main "$@"
