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

NODE_DIR="$BASE_DIR/node"   # private Node, only used when the system one is too old
NODE_BIN=""                 # set in the Node step
# Runs a command as the app user, with the Node we picked first on PATH (npm needs it).
as_app() { runuser -u "$APP_USER" -- env HOME="$BASE_DIR" PATH="$(dirname "$NODE_BIN"):$PATH" "$@"; }

# Runs pm2 with the Node it was installed with (nvm keeps them side by side).
pm2_cmd() { env PATH="$(dirname "$PM2_BIN"):$(dirname "$NODE_BIN"):$PATH" "$PM2_BIN" "$@"; }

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
# Lights Down Under needs Node 22.13+. If the server's own Node is older, we don't touch it (other
# apps may depend on it): we put an official Node build in $NODE_DIR just for this app instead.
node_ok() { # node_ok /path/to/node
  [[ -x $1 ]] && "$1" -e '
    const [a, b] = process.versions.node.split(".").map(Number);
    process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)' 2>/dev/null
}
if ! command -v git >/dev/null || ! command -v curl >/dev/null; then
  echo "    Installing git and curl…"
  quiet apt-get update
  quiet env DEBIAN_FRONTEND=noninteractive apt-get install -y git curl ca-certificates
fi

# An earlier version of this script added the NodeSource apt repo, which can't install over Ubuntu's
# own nodejs/libnode-dev packages. If that's what happened, take the repo back out so 'apt upgrade'
# doesn't keep failing on it.
if compgen -G '/etc/apt/sources.list.d/nodesource.*' >/dev/null \
   && ! dpkg-query -W -f='${Version}' nodejs 2>/dev/null | grep -q nodesource; then
  rm -f /etc/apt/sources.list.d/nodesource.* /etc/apt/preferences.d/nodejs /etc/apt/preferences.d/nsolid
  quiet apt-get update || true
  ok "Removed the NodeSource apt repo an earlier run added (your system Node is untouched)"
fi

system_node=$(command -v node || true)
if [[ -n $system_node ]] && node_ok "$system_node"; then
  NODE_BIN=$system_node
  ok "Using the system Node $("$NODE_BIN" -v)"
elif node_ok "$NODE_DIR/bin/node"; then
  NODE_BIN="$NODE_DIR/bin/node"
  ok "Using Node $("$NODE_BIN" -v) in $NODE_DIR"
else
  case "$(dpkg --print-architecture)" in
    amd64) node_arch=x64 ;;
    arm64) node_arch=arm64 ;;
    *) die "No official Node build for $(dpkg --print-architecture). Install Node 22.13+ yourself, then run this again." ;;
  esac
  [[ -n $system_node ]] && echo "    System Node is $("$system_node" -v 2>/dev/null || echo unknown), too old. Leaving it alone for your other apps."
  echo "    Downloading Node.js $NODE_MAJOR for this app only…"
  dist="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
  sums=$(curl -fsSL "$dist/SHASUMS256.txt")
  tarball=$(awk -v f="linux-${node_arch}.tar.gz" '$2 ~ f"$" {print $2}' <<<"$sums")
  [[ -n $tarball ]] || die "Couldn't find a Node $NODE_MAJOR download for linux-$node_arch."
  tmp=$(mktemp -d)
  curl -fsSL "$dist/$tarball" -o "$tmp/$tarball"
  (cd "$tmp" && grep " $tarball\$" <<<"$sums" | sha256sum -c --status -) || die "Node download failed its checksum."
  mkdir -p "$BASE_DIR"
  rm -rf "$NODE_DIR.new"
  mkdir -p "$NODE_DIR.new"
  tar -xzf "$tmp/$tarball" -C "$NODE_DIR.new" --strip-components=1 --no-same-owner
  rm -rf "$tmp" "$NODE_DIR"
  mv "$NODE_DIR.new" "$NODE_DIR"
  NODE_BIN="$NODE_DIR/bin/node"
  node_ok "$NODE_BIN" || die "The downloaded Node didn't run."
  ok "Installed Node $("$NODE_BIN" -v) in $NODE_DIR (used only by this app)"
fi

# ---------------------------------------------------------------------------
step "App user"
if id -u "$APP_USER" >/dev/null 2>&1; then
  ok "User '$APP_USER' exists"
else
  useradd --system --create-home --home-dir "$BASE_DIR" --shell /usr/sbin/nologin "$APP_USER" 2>/dev/null
  ok "Created system user '$APP_USER' (no login) with home $BASE_DIR"
fi
mkdir -p "$BASE_DIR"
chown "$APP_USER:$APP_USER" "$BASE_DIR"

# ---------------------------------------------------------------------------
step "Code"
# The code is owned by root and only readable by the app, so a compromised app can't change its
# own code or the pm2 config that root runs. Only data/ (and reading .env) belongs to the app user.
cd "$BASE_DIR"
if (( FRESH )); then
  git clone --quiet --branch "$BRANCH" "$REPO" "$APP_DIR"
  ok "Cloned $REPO into $APP_DIR"
else
  chown -R root:root "$APP_DIR"   # earlier versions left the code owned by the app user
  before=$(git -C "$APP_DIR" rev-parse --short HEAD)
  git -C "$APP_DIR" pull --quiet --ff-only origin "$BRANCH" \
    || die "git pull failed. Someone may have edited files in $APP_DIR directly; check 'git -C $APP_DIR status'."
  after=$(git -C "$APP_DIR" rev-parse --short HEAD)
  if [[ $before == "$after" ]]; then ok "Already up to date ($after)"; else ok "Updated $before → $after"; fi
fi
cd "$APP_DIR"

step "Dependencies"
quiet env PATH="$(dirname "$NODE_BIN"):$PATH" npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error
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
  salt=$("$NODE_BIN" -e"console.log(require('crypto').randomBytes(32).toString('hex'))")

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
  ok "Wrote .env (secret salt generated)"
fi
chown "root:$APP_USER" .env   # root edits it; the app can only read it
chmod 640 .env
mkdir -p data
chown -R "$APP_USER:$APP_USER" data
chmod 750 data
PORT=$(grep -E '^PORT=' .env | cut -d= -f2 || true); PORT=${PORT:-3000}

# ---------------------------------------------------------------------------
# If R2 photo storage is set up, copy any photos still on disk into the bucket (skips ones already there).
if grep -qE '^R2_BUCKET=.+' .env; then
  step "Photos in R2"
  quiet as_app "$NODE_BIN" --disable-warning=ExperimentalWarning scripts/media-sync.js     || die "Couldn't reach the R2 bucket. Check the R2_* settings in .env (details in $LOG)."
  ok "$(tail -n 1 "$LOG")"
fi

step "pm2"
# Use the pm2 you already have. A piped script doesn't load your shell profile, so look for one
# installed through nvm or similar too.
PM2_BIN=$(command -v pm2 || true)
if [[ -z $PM2_BIN ]]; then
  PM2_BIN=$(bash -lic 'command -v pm2' </dev/null 2>/dev/null | tail -n 1 || true)
  [[ -x $PM2_BIN ]] || PM2_BIN=""
fi
if [[ -z $PM2_BIN ]]; then
  PM2_BIN=$(ls -1d /root/.nvm/versions/node/*/bin/pm2 2>/dev/null | sort -V | tail -n 1 || true)
fi
if [[ -z $PM2_BIN ]]; then
  quiet env PATH="$(dirname "$NODE_BIN"):$PATH" "$(dirname "$NODE_BIN")/npm" install -g pm2 --no-audit --no-fund --no-update-notifier --loglevel=error
  PM2_BIN="$(dirname "$NODE_BIN")/pm2"
  [[ -x /usr/local/bin/pm2 || $(dirname "$PM2_BIN") == /usr/bin ]] || ln -s "$PM2_BIN" /usr/local/bin/pm2
  ok "Installed pm2 $(pm2_cmd -v 2>/dev/null | tail -1)"
else
  ok "Using pm2 $(pm2_cmd -v 2>/dev/null | tail -1) ($PM2_BIN)"
fi

# Clean up the systemd unit an earlier version of this script created, so two copies don't fight over the port.
if [[ -f /etc/systemd/system/$SERVICE.service ]]; then
  systemctl disable --now "$SERVICE" >/dev/null 2>&1 || true
  rm -f "/etc/systemd/system/$SERVICE.service"
  systemctl daemon-reload 2>/dev/null || true
  ok "Removed old systemd service"
fi

export LDU_USER="$APP_USER" LDU_NODE="$NODE_BIN"   # read by ecosystem.config.cjs
quiet pm2_cmd startOrReload ecosystem.config.cjs --update-env
quiet pm2_cmd save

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
  pm2_cmd logs ldu --lines 30 --nostream || true
  die "Fix the error above, then run this script again."
fi
if ! ls /etc/systemd/system/pm2-*.service >/dev/null 2>&1; then
  if [[ -d /run/systemd/system ]] && quiet pm2_cmd startup systemd -u root --hp /root && quiet pm2_cmd save; then
    ok "pm2 will now start on boot (pm2-root service)"
  else
    warn "pm2 isn't set to start on boot. Run 'pm2 startup' once, then 'pm2 save'."
  fi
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
      warn "Skipped. Create one later with: cd $APP_DIR && runuser -u $APP_USER -- $NODE_BIN scripts/user.js add you@example.com --owner"
    fi
  else
    warn "No accounts yet. Create one with: cd $APP_DIR && runuser -u $APP_USER -- $NODE_BIN scripts/user.js add you@example.com --owner"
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

    cloudflared on a different machine? Set HOST and TRUSTED_PROXIES in $APP_DIR/.env
    (README → step 5, the tunnel) and point the tunnel at this server's LAN IP instead.

    Before launch, also set up map tiles (README → "Map tiles").
EOF
fi

printf '\n'
bold "Done. To update later, run this script again."
}

main "$@"
