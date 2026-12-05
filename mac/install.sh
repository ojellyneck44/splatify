#!/bin/bash
# Installs the splatify worker on this Mac as a launchd agent: it starts at login (and after a restart),
# restarts itself if it crashes, and resumes a half-finished job.
# Usage: mac/install.sh https://splatlet.pages.dev <WORKER_TOKEN>
set -euo pipefail
API=${1:?Usage: mac/install.sh <site url> <worker token>}
TOKEN=${2:?Usage: mac/install.sh <site url> <worker token>}
REPO=$(cd "$(dirname "$0")/.." && pwd)
SUP="$HOME/Library/Application Support/Splatlet"
LOGS="$HOME/Library/Logs/Splatlet"
LABEL=net.splatlet.worker
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$SUP/bin" "$LOGS" "$HOME/Library/LaunchAgents"

command -v brew >/dev/null || { echo "Install Homebrew first: https://brew.sh"; exit 1; }
command -v colmap >/dev/null || brew install colmap
command -v node >/dev/null || brew install node
NODE=$(command -v node)

# Brush (Apache-2.0), from its official GitHub release, checked against the published SHA-256.
if [ ! -x "$SUP/bin/brush_app" ]; then
  V=v0.3.0 F=brush-app-aarch64-apple-darwin.tar.xz
  URL=https://github.com/ArthurBrussee/brush/releases/download/$V
  T=$(mktemp -d)
  curl -fsSL "$URL/$F" -o "$T/$F"
  curl -fsSL "$URL/$F.sha256" -o "$T/$F.sha256"
  [ "$(awk '{print $1}' "$T/$F.sha256")" = "$(shasum -a 256 "$T/$F" | awk '{print $1}')" ] || { echo "Brush download failed its checksum"; exit 1; }
  tar -xf "$T/$F" -C "$T"
  mv "$T/brush-app-aarch64-apple-darwin/brush_app" "$SUP/bin/brush_app"
  xattr -d com.apple.quarantine "$SUP/bin/brush_app" 2>/dev/null || true
  rm -rf "$T"
fi

(cd "$REPO" && npm install --omit=dev --silent) # splat-transform

# Keep the learned training speed if there's an old config.
API="$API" TOKEN="$TOKEN" C="$SUP/config.json" "$NODE" -e '
  const fs = require("fs"), c = process.env.C;
  const old = fs.existsSync(c) ? JSON.parse(fs.readFileSync(c, "utf8")) : {};
  fs.writeFileSync(c, JSON.stringify({ ...old, api: process.env.API, token: process.env.TOKEN }, null, 2), { mode: 0o600 });'

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$REPO/mac/worker.mjs</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Adaptive</string>
  <key>Nice</key><integer>10</integer>
  <key>LowPriorityIO</key><true/>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>StandardOutPath</key><string>$LOGS/worker.log</string>
  <key>StandardErrorPath</key><string>$LOGS/worker.log</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UID" "$PLIST"
echo "splatify worker is running. Log: $LOGS/worker.log"
echo "Optional, to keep working with the lid closed while plugged in: sudo $REPO/mac/lid-closed.sh"
