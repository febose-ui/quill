#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENGINE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DIST_ENTRY="$ENGINE_DIR/dist/index.js"
PLIST_LABEL="local.quill.engine"
LAUNCH_AGENTS_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$LAUNCH_AGENTS_DIR/${PLIST_LABEL}.plist"
LOG_DIR="$HOME/Library/Logs/Quill"
LOG_FILE="$LOG_DIR/engine.log"

NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" || ! -x "$NODE_BIN" ]]; then
  for candidate in /opt/homebrew/bin/node /usr/local/bin/node; do
    if [[ -x "$candidate" ]]; then
      NODE_BIN="$candidate"
      break
    fi
  done
fi

if [[ -z "$NODE_BIN" || ! -x "$NODE_BIN" ]]; then
  echo "ERROR: node binary not found" >&2
  exit 1
fi

if [[ ! -f "$DIST_ENTRY" ]]; then
  echo "Building engine before installing launchd service..."
  (cd "$ENGINE_DIR" && pnpm build)
fi

mkdir -p "$LAUNCH_AGENTS_DIR" "$LOG_DIR"

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${PLIST_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${DIST_ENTRY}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${ENGINE_DIR}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/opt/homebrew/opt/openjdk@21/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>NODE_ENV</key>
    <string>production</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_FILE}</string>
  <key>StandardErrorPath</key>
  <string>${LOG_FILE}</string>
  <key>ProcessType</key>
  <string>Interactive</string>
</dict>
</plist>
EOF

GUI_DOMAIN="gui/$(id -u)"
if launchctl print "${GUI_DOMAIN}/${PLIST_LABEL}" >/dev/null 2>&1; then
  launchctl bootout "${GUI_DOMAIN}/${PLIST_LABEL}" >/dev/null 2>&1 || true
  for _ in $(seq 1 20); do
    if ! launchctl print "${GUI_DOMAIN}/${PLIST_LABEL}" >/dev/null 2>&1; then
      break
    fi
    sleep 0.25
  done
fi
launchctl bootstrap "$GUI_DOMAIN" "$PLIST_PATH"
launchctl kickstart -k "${GUI_DOMAIN}/${PLIST_LABEL}" >/dev/null 2>&1 || true

echo "Installed $PLIST_PATH"
echo "Logs: $LOG_FILE"

echo "Waiting for http://127.0.0.1:8730/health..."
for _ in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:8730/health" >/dev/null 2>&1; then
    curl -s "http://127.0.0.1:8730/health"
    echo ""
    exit 0
  fi
  sleep 0.5
done

echo "WARNING: Engine did not respond on /health within 30s. Recent logs:" >&2
tail -n 30 "$LOG_FILE" >&2 || true
exit 1
