#!/usr/bin/env bash
# ==============================================================================
# AIRA Auto-Boot Voice Companion Launcher (Raspberry Pi 3B+)
# Runs under systemd --user (aira-chat.service) or desktop session on boot:
#   1. Loads device/.env (Render API URL, Gemini Key, Elder Credentials)
#   2. Waits for Wi-Fi / Internet & wakes Render Cloud API (--auto-boot)
#   3. Runs aira_chat.py in Hybrid Wake-Word ('Hey Aira') + [Enter] + 3.5" Touch mode
# ==============================================================================

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="${HOME}/aira/logs"
mkdir -p "$LOG_DIR"
CONSOLE_LOG="/tmp/aira_console.log"
LIVE_STATUS="/tmp/aira_live_status.txt"
: > "$CONSOLE_LOG"
printf "[BOOT] Starting AIRA Auto-Boot...\n" > "$LIVE_STATUS"

log_boot() {
  echo "$*"
  echo "$*" >> "$CONSOLE_LOG"
}

# Export user runtime env required by PipeWire (paplay/pactl) & Bluetooth audio
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=${XDG_RUNTIME_DIR}/bus}"
export PYTHONUNBUFFERED=1
export AIRA_BOOT_LOG_ACTIVE=1

log_boot "===================================================================="
log_boot "🌸 [$(date '+%H:%M:%S')] AIRA Auto-Boot Starting..."
log_boot "   Repo Dir: $REPO_DIR"
log_boot "===================================================================="

# Load device/.env or ~/aira/.env if present
for ENV_FILE in "$SCRIPT_DIR/.env" "${HOME}/aira/.env" "$REPO_DIR/.env"; do
  if [ -f "$ENV_FILE" ]; then
    log_boot "📄 Loading config from $ENV_FILE"
    set -a
    # shellcheck disable=SC1090
    source "$ENV_FILE"
    set +a
    break
  fi
done

export AIRA_API_URL="${AIRA_API_URL:-https://aira-api-xszs.onrender.com}"

# Detect best Python interpreter (prefer ~/aira/venv -> repo .venv -> system python3)
PYTHON_BIN=""
for CAND in \
  "${HOME}/aira/venv/bin/python" \
  "$REPO_DIR/.venv/bin/python" \
  "$SCRIPT_DIR/.venv/bin/python" \
  "$(command -v python3 || true)"; do
  if [ -n "$CAND" ] && [ -x "$CAND" ]; then
    PYTHON_BIN="$CAND"
    break
  fi
done

if [ -z "$PYTHON_BIN" ]; then
  log_boot "❌ Error: No python3 interpreter found!"
  exit 1
fi
log_boot "🐍 Using Python: $PYTHON_BIN"

# Launch AIRA companion in auto-boot mode (waits for Wi-Fi/Render + listens hands-free)
cd "$REPO_DIR" || exit 1
log_boot "🚀 Launching AIRA Companion -> Backend: $AIRA_API_URL"
printf "[NET] Connecting Wi-Fi & AIRA Cloud...\n" > "$LIVE_STATUS"
exec "$PYTHON_BIN" "$SCRIPT_DIR/aira_chat.py" \
  --auto-boot \
  --wait-timeout 90 \
  --api-url "$AIRA_API_URL"
