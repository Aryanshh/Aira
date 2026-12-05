#!/usr/bin/env bash
# ==============================================================================
# AIRA Auto-Boot Voice Companion Launcher (Raspberry Pi 3B+)
# Runs under systemd --user (aira-chat.service) or desktop session on boot:
#   1. Ensures PipeWire / PulseAudio user socket is ready
#   2. Loads device/.env (Render API URL, Gemini Key, Elder Credentials)
#   3. Connects Mivi Play Bluetooth speaker (non-blocking if currently off)
#   4. Waits for Wi-Fi / Internet & wakes Render Cloud API (--auto-boot)
#   5. Runs aira_chat.py in Hybrid Wake-Word ('Hey Aira') + [Enter] + 3.5" Touch mode
# ==============================================================================

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="${HOME}/aira/logs"
mkdir -p "$LOG_DIR"

# Export user runtime env required by PipeWire (paplay/pactl) & Bluetooth audio
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=${XDG_RUNTIME_DIR}/bus}"
export PYTHONUNBUFFERED=1

echo "===================================================================="
echo "🌸 [$(date '+%Y-%m-%d %H:%M:%S')] AIRA Auto-Boot Starting..."
echo "   Repo Dir: $REPO_DIR"
echo "===================================================================="

# Load device/.env or ~/aira/.env if present
for ENV_FILE in "$SCRIPT_DIR/.env" "${HOME}/aira/.env" "$REPO_DIR/.env"; do
  if [ -f "$ENV_FILE" ]; then
    echo "📄 Loading config from $ENV_FILE"
    set -a
    # shellcheck disable=SC1090
    source "$ENV_FILE"
    set +a
    break
  fi
done

export AIRA_API_URL="${AIRA_API_URL:-https://aira-api.onrender.com}"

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
  echo "❌ Error: No python3 interpreter found!"
  exit 1
fi
echo "🐍 Using Python: $PYTHON_BIN"

# Wait up to 25 seconds for PipeWire / PulseAudio user audio server on boot
if command -v pactl >/dev/null 2>&1; then
  echo "🔊 Waiting for PipeWire / PulseAudio session..."
  for i in $(seq 1 25); do
    if pactl info >/dev/null 2>&1; then
      echo "✅ Audio server ready."
      break
    fi
    sleep 1
  done
fi

# Best-effort Bluetooth reconnect for Mivi Play speaker (allow Bluetooth radio 3s to settle)
sleep 3
echo "📡 Checking Mivi Play Bluetooth speaker..."
export SCRIPT_DIR_PY="$SCRIPT_DIR"
"$PYTHON_BIN" - << 'PY' || true
import sys, os
sys.path.insert(0, os.environ.get("SCRIPT_DIR_PY", ""))
try:
    from aira_tts import auto_connect_speaker
    sink = auto_connect_speaker()
    if sink:
        print(f"🔊 Speaker sink ready: {sink}")
    else:
        print("⚠️ Bluetooth speaker not connected yet; will auto-retry when speaking.")
except Exception as e:
    print(f"⚠️ Speaker pre-connect note: {e}")
PY

# Launch AIRA companion in auto-boot mode (waits for Wi-Fi/Render + listens hands-free)
cd "$REPO_DIR" || exit 1
echo "🚀 Launching AIRA Companion -> Backend: $AIRA_API_URL"
exec "$PYTHON_BIN" "$SCRIPT_DIR/aira_chat.py" \
  --auto-boot \
  --wait-timeout 90 \
  --api-url "$AIRA_API_URL"
