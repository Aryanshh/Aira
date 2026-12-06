#!/usr/bin/env bash
# ==============================================================================
# AIRA One-Command Raspberry Pi Auto-Start Installer
# Configures the Pi so on EVERY power-on / reboot:
#   1. Pi auto-logs into Desktop session & brings up Wi-Fi + PipeWire + Mivi Play
#   2. aira-chat.service (systemd --user) auto-starts aira_chat.py (--auto-boot)
#      -> waits for Wi-Fi & Render Cloud API (https://aira-api-xszs.onrender.com)
#      -> runs hands-free 'Hey Aira' + [Enter] + 3.5" touch wake + Medicine Alarms
#   3. ~/.config/autostart/aira-screen.desktop opens aira_screen.py --fullscreen
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="$SCRIPT_DIR/.env"
LOG_DIR="${HOME}/aira/logs"
MODEL_DIR="${HOME}/aira/models"

echo "===================================================================="
echo "🌸 AIRA Raspberry Pi Auto-Boot Installer (Voice + 3.5\" Screen)"
echo "===================================================================="
echo "   Repo directory : $REPO_DIR"
echo "   User           : $USER"
echo ""

mkdir -p "$LOG_DIR" "$MODEL_DIR" "${HOME}/.config/systemd/user" "${HOME}/.config/autostart"
chmod +x "$SCRIPT_DIR/aira_boot.sh"
[ -f "$SCRIPT_DIR/launch_kiosk.sh" ] && chmod +x "$SCRIPT_DIR/launch_kiosk.sh"

# 1. Locate Python interpreter
PYTHON_BIN=""
for CAND in \
  "${HOME}/aira/venv/bin/python" \
  "$REPO_DIR/.venv/bin/python" \
  "$(command -v python3 || true)"; do
  if [ -n "$CAND" ] && [ -x "$CAND" ]; then
    PYTHON_BIN="$CAND"
    break
  fi
done
echo "🐍 Python selected: $PYTHON_BIN"

# 2. Configure device/.env (preserve existing values as defaults if present)
EXISTING_API="https://aira-api-xszs.onrender.com"
EXISTING_KEY=""
EXISTING_CODE="AIRA-7K3Q"
EXISTING_PIN="1234"
if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE" || true
  set +a
  EXISTING_API="${AIRA_API_URL:-$EXISTING_API}"
  if [ "$EXISTING_API" = "https://aira-api.onrender.com" ]; then
    EXISTING_API="https://aira-api-xszs.onrender.com"
  fi
  EXISTING_KEY="${GEMINI_API_KEY:-}"
  EXISTING_CODE="${AIRA_ACCESS_CODE:-$EXISTING_CODE}"
  EXISTING_PIN="${AIRA_PIN:-$EXISTING_PIN}"
fi

echo ""
read -r -p "🌐 Backend API URL [${EXISTING_API}]: " INPUT_API
AIRA_API_URL="${INPUT_API:-$EXISTING_API}"

if [ -n "$EXISTING_KEY" ]; then
  read -r -p "🔑 Gemini API Key [already set — press Enter to keep, or paste new]: " INPUT_KEY
  GEMINI_API_KEY="${INPUT_KEY:-$EXISTING_KEY}"
else
  read -r -p "🔑 Gemini API Key (press Enter to skip for offline mode): " INPUT_KEY
  GEMINI_API_KEY="${INPUT_KEY:-}"
fi

read -r -p "🪪 Elder Access Code [${EXISTING_CODE}]: " INPUT_CODE
AIRA_ACCESS_CODE="${INPUT_CODE:-$EXISTING_CODE}"

read -r -p "🔢 Elder 4-digit PIN [${EXISTING_PIN}]: " INPUT_PIN
AIRA_PIN="${INPUT_PIN:-$EXISTING_PIN}"

cat << EOF > "$ENV_FILE"
# AIRA Raspberry Pi Auto-Boot Configuration
AIRA_API_URL=${AIRA_API_URL}
GEMINI_API_KEY=${GEMINI_API_KEY}
AIRA_ACCESS_CODE=${AIRA_ACCESS_CODE}
AIRA_PIN=${AIRA_PIN}
AIRA_VOICE=swara
AIRA_MIC_DEVICE=USB
AIRA_MIC_GAIN=2.5
AIRA_BUTTON_GPIO=${AIRA_BUTTON_GPIO:-26}
AIRA_SOS_GPIO=${AIRA_SOS_GPIO:-5}
AIRA_SPEAKER_NAME=${AIRA_SPEAKER_NAME:-mivi play,mivi}
AIRA_SPEAKER_KEEPALIVE_SEC=${AIRA_SPEAKER_KEEPALIVE_SEC:-20}
EOF
chmod 600 "$ENV_FILE"
echo "✅ Saved configuration to $ENV_FILE (permissions: 600)"

# Prevent WirePlumber/PipeWire from suspending Bluetooth audio sinks on idle
WP_CONF_DIR="${HOME}/.config/wireplumber/wireplumber.conf.d"
WP_LUA_DIR="${HOME}/.config/wireplumber/main.lua.d"
mkdir -p "$WP_CONF_DIR" "$WP_LUA_DIR"
cat << 'EOF' > "${WP_CONF_DIR}/51-aira-bt-keepalive.conf"
monitor.bluez.rules = [
  {
    matches = [
      { node.name = "~bluez_output.*" }
    ]
    actions = {
      update-props = {
        session.suspend-timeout-seconds = 0
      }
    }
  }
]
EOF
cat << 'EOF' > "${WP_LUA_DIR}/51-aira-bt-keepalive.lua"
table.insert(bluez_monitor.rules, {
  matches = {
    { { "node.name", "matches", "bluez_output.*" } },
  },
  apply_properties = {
    ["session.suspend-timeout-seconds"] = 0,
  },
})
EOF
echo "✅ Configured WirePlumber Bluetooth speaker stay-awake rules"

# Install optional GPIO push-button & low-latency mpg123 audio decoder packages on Pi OS (non-fatal)
if command -v apt-get >/dev/null 2>&1; then
  sudo apt-get install -y -qq python3-gpiozero python3-rpi-lgpio mpg123 >/dev/null 2>&1 || true
fi

# 3. Check Vosk Wake-Word Model for hands-free 'Hey Aira'
HAS_VOSK=false
for D in \
  "${MODEL_DIR}/vosk-model-small-hi-0.22" \
  "${MODEL_DIR}/vosk-model-small-en-in-0.4" \
  "${MODEL_DIR}/vosk-model-small-en-us-0.15"; do
  if [ -d "$D" ]; then
    HAS_VOSK=true
    echo "✅ Found Vosk wake-word model: $D"
    break
  fi
done

if [ "$HAS_VOSK" = false ]; then
  echo ""
  echo "⚠️  No Vosk offline wake-word model found in ${MODEL_DIR}."
  echo "   Without it, 'Hey Aira' hands-free wake won't trigger (only touchscreen/Enter will)."
  read -r -p "⬇️  Download Hindi+Hinglish Vosk small model (~42MB) now? [Y/n]: " DL_CHOICE
  DL_CHOICE=${DL_CHOICE:-Y}
  if [[ "$DL_CHOICE" =~ ^[Yy]$ ]]; then
    ZIP_PATH="/tmp/vosk-hi.zip"
    wget -q --show-progress -O "$ZIP_PATH" "https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip" && \
      unzip -q -o "$ZIP_PATH" -d "$MODEL_DIR" && \
      rm -f "$ZIP_PATH" && \
      echo "✅ Installed Vosk Hindi model to ${MODEL_DIR}/vosk-model-small-hi-0.22" || \
      echo "⚠️ Download failed; you can download later into ${MODEL_DIR}/"
  fi
fi

# 4. Install systemd --user service for aira_chat.py
SERVICE_PATH="${HOME}/.config/systemd/user/aira-chat.service"
cat << EOF > "$SERVICE_PATH"
[Unit]
Description=AIRA Voice Companion & Medicine Alarm Daemon
After=network-online.target pipewire-pulse.service wireplumber.service bluetooth.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${REPO_DIR}
Environment=SCRIPT_DIR_PY=${SCRIPT_DIR}
ExecStart=/usr/bin/env bash ${SCRIPT_DIR}/aira_boot.sh
Restart=always
RestartSec=5
StandardOutput=append:${LOG_DIR}/aira-chat.log
StandardError=append:${LOG_DIR}/aira-chat.log

[Install]
WantedBy=default.target
EOF

# Ensure user can access /dev/fb1 (ILI9486 eyes) and /dev/input/* (XPT2046 touch) without root
sudo usermod -aG video,input "$USER" 2>/dev/null || true

# Enable user lingering so user services start automatically at boot
if command -v loginctl >/dev/null 2>&1; then
  loginctl enable-linger "$USER" 2>/dev/null || sudo loginctl enable-linger "$USER" 2>/dev/null || true
fi

# 4b. Install systemd --user service for Live Eyes on 3.5" ILI9486 SPI LCD (/dev/fb1)
EYES_SERVICE_PATH="${HOME}/.config/systemd/user/aira-eyes.service"
cat << EOF > "$EYES_SERVICE_PATH"
[Unit]
Description=AIRA Live Eyes Renderer (3.5-inch ILI9486 /dev/fb1)
After=aira-chat.service

[Service]
Type=simple
WorkingDirectory=${REPO_DIR}
ExecStart=${PYTHON_BIN} ${SCRIPT_DIR}/aira_eyes.py
Restart=always
RestartSec=3
StandardOutput=append:${LOG_DIR}/aira-eyes.log
StandardError=append:${LOG_DIR}/aira-eyes.log

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable aira-chat.service
systemctl --user enable aira-eyes.service
echo "✅ Installed & enabled systemd user services: aira-chat.service & aira-eyes.service"

# 5. Optional Desktop Autostart for 3.5-inch Tkinter UI window (leave disabled when SSH/Pi Connect uses normal desktop)
SCREEN_DESKTOP="${HOME}/.config/autostart/aira-screen.desktop"
rm -f "$SCREEN_DESKTOP" 2>/dev/null || true
echo "✅ Desktop (:0) left at normal resolution for SSH / Raspberry Pi Connect (3.5\" eyes run on /dev/fb1)."

# 6. Optional: Ensure Desktop Auto-Login & Network Wait on Boot
if command -v raspi-config >/dev/null 2>&1; then
  echo ""
  read -r -p "🖥️  Enable Raspberry Pi Desktop Auto-Login so screen & audio start unattended on power-on? [Y/n]: " AUTOLOGIN
  AUTOLOGIN=${AUTOLOGIN:-Y}
  if [[ "$AUTOLOGIN" =~ ^[Yy]$ ]]; then
    sudo raspi-config nonint do_boot_behaviour B4 || true
    echo "✅ Enabled Desktop Auto-Login (B4)."
  fi
fi

# Start the voice & 3.5" eyes services now so user can test immediately without rebooting
echo ""
read -r -p "🚀 Start aira-chat & aira-eyes services right now? [Y/n]: " START_NOW
START_NOW=${START_NOW:-Y}
if [[ "$START_NOW" =~ ^[Yy]$ ]]; then
  systemctl --user restart aira-chat.service
  systemctl --user restart aira-eyes.service || true
  sleep 2
  systemctl --user --no-pager status aira-chat.service aira-eyes.service || true
fi

echo ""
echo "===================================================================="
echo "✨ AIRA Auto-Boot Installation Complete!"
echo "===================================================================="
echo "On every Raspberry Pi power-on:"
echo "  1. Wi-Fi connects & AIRA wakes ${AIRA_API_URL}"
echo "  2. aira_chat.py runs silent boot & listens via 'Hey Aira' + Talk Switch (Pin 37+39) + SOS Switch (Pin 29+30)"
echo "  3. aira_eyes.py renders zero-lag animated eyes directly on 3.5\" ILI9486 LCD (/dev/fb1)"
echo "  4. SSH / Raspberry Pi Connect Desktop stays at normal screen dimensions"
echo ""
echo "Useful commands:"
echo "  • Test 2-wire button    : ${PYTHON_BIN} ${SCRIPT_DIR}/aira_button.py"
echo "  • Watch live voice logs : tail -f ${LOG_DIR}/aira-chat.log"
echo "  • Restart voice / eyes  : systemctl --user restart aira-chat aira-eyes"
echo "  • Stop voice / eyes     : systemctl --user stop aira-chat aira-eyes"
echo "  • Test reboot right now : sudo reboot"
echo "===================================================================="
