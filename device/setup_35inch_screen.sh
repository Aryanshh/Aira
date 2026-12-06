#!/usr/bin/env bash
# ==============================================================================
# AIRA 3.5-inch LCD Touchscreen Installer & Configurator for Raspberry Pi 3B+
# Supports:
#   1. GPIO SPI 3.5" TFT LCD (Waveshare 3.5a/b, MPI3501, ILI9486 + XPT2046 Touch)
#   2. HDMI 3.5" LCD (480x320 60Hz HDMI + SPI Touch)
# Supports Raspberry Pi OS Bookworm (/boot/firmware/config.txt) & Bullseye (/boot/config.txt).
# ==============================================================================

set -e

echo "===================================================================="
echo "🌸 AIRA 3.5-inch Touchscreen Setup for Raspberry Pi 3B+"
echo "===================================================================="

# Check root privileges
if [ "$EUID" -ne 0 ]; then
  echo "⚠️ Please run as root: sudo bash device/setup_35inch_screen.sh"
  exit 1
fi

# 1. Locate the correct config.txt (Bookworm vs older Pi OS)
if [ -f "/boot/firmware/config.txt" ]; then
  BOOT_CONFIG="/boot/firmware/config.txt"
elif [ -f "/boot/config.txt" ]; then
  BOOT_CONFIG="/boot/config.txt"
else
  echo "❌ Error: Could not find Raspberry Pi boot config file!"
  exit 1
fi

echo "📁 Detected Boot Config: $BOOT_CONFIG"
BACKUP_CONFIG="${BOOT_CONFIG}.aira.bak"
if [ ! -f "$BACKUP_CONFIG" ]; then
  echo "💾 Creating backup of boot config at $BACKUP_CONFIG..."
  cp "$BOOT_CONFIG" "$BACKUP_CONFIG"
fi

# 2. Ask user for screen type (Default: 1. GPIO SPI)
echo ""
echo "Select your 3.5-inch screen connection type:"
echo "  [1] GPIO Header SPI Screen (Waveshare 3.5\" A/B, MPI3501, ILI9486) [Recommended]"
echo "  [2] HDMI 3.5\" LCD Screen (HDMI video cable + GPIO for touch)"
read -r -p "Enter choice [1 or 2] (default 1): " SCREEN_CHOICE
SCREEN_CHOICE=${SCREEN_CHOICE:-1}

# 3. Apply screen configuration to config.txt
echo ""
echo "⚙️ Configuring display resolution (480x320 landscape) and touch drivers..."

# Remove previous aira LCD block if re-running
sed -i '/# === AIRA 3.5 INCH LCD CONFIG START ===/,/# === AIRA 3.5 INCH LCD CONFIG END ===/d' "$BOOT_CONFIG"

if [ "$SCREEN_CHOICE" == "1" ]; then
  cat << 'EOF' >> "$BOOT_CONFIG"

# === AIRA 3.5 INCH LCD CONFIG START ===
# GPIO SPI 3.5" TFT LCD (ILI9486 / XPT2046 Touch) on /dev/fb1
# Leaves HDMI / Pi Connect / SSH at normal desktop dimensions!
dtparam=i2c_arm=on
dtparam=spi=on
enable_uart=1
dtoverlay=waveshare35a:rotate=90,swapxy=1,speed=32000000,fps=30
max_usb_current=1
# === AIRA 3.5 INCH LCD CONFIG END ===
EOF
  echo "✅ Added Waveshare 3.5\" GPIO SPI overlay (480x320 on /dev/fb1, keeping SSH/Desktop normal size)."
else
  cat << 'EOF' >> "$BOOT_CONFIG"

# === AIRA 3.5 INCH LCD CONFIG START ===
# HDMI 3.5" LCD (480x320 at 60Hz + XPT2046 touch)
hdmi_force_hotplug=1
config_hdmi_boost=7
hdmi_group=2
hdmi_mode=87
hdmi_cvt 480 320 60 6 0 0 0
hdmi_drive=2
display_rotate=0
# Touch Controller (XPT2046 / ADS7846)
dtparam=spi=on
dtoverlay=ads7846,cs=1,penirq=25,penirq_pull=2,speed=50000,keep_vref_on=0,swapxy=0,pmax=255,xohms=150,xmin=200,xmax=3900,ymin=200,ymax=3900
# === AIRA 3.5 INCH LCD CONFIG END ===
EOF
  echo "✅ Added HDMI 3.5\" 480x320 resolution and touch controller overlay."
fi

# 4. Install system packages for GUI and Touch
echo ""
echo "📦 Installing GUI and touch dependencies (python3-tk, xinput-calibrator, evtest)..."
apt-get update -y -qq
apt-get install -y -qq python3-tk xinput-calibrator evtest libinput-tools || true

# 5. Grant framebuffer & touch permissions and configure autostart
TARGET_USER="${SUDO_USER:-$USER}"
USER_HOME=$(eval echo "~${TARGET_USER}")
usermod -aG video,input "$TARGET_USER" 2>/dev/null || true

if [ "$SCREEN_CHOICE" == "1" ]; then
  echo "✅ Added ${TARGET_USER} to video,input groups for direct /dev/fb1 eyes + XPT2046 touch."
  echo "   Run 'bash device/setup_autostart_pi.sh' (or start aira-eyes.service) to auto-launch eyes on boot."
else
  AUTOSTART_DIR="${USER_HOME}/.config/autostart"
  mkdir -p "$AUTOSTART_DIR"
  cat << EOF > "${AUTOSTART_DIR}/aira-screen.desktop"
[Desktop Entry]
Type=Application
Name=AIRA 3.5-inch Tabletop Screen
Comment=AIRA Elder Companion Touchscreen
Exec=/usr/bin/python3 ${USER_HOME}/Aira/device/aira_screen.py --split-cmd
Terminal=false
StartupNotify=false
EOF
  chown -R "${TARGET_USER}:${TARGET_USER}" "$AUTOSTART_DIR"
  echo "✅ Created autostart entry: ${AUTOSTART_DIR}/aira-screen.desktop"
fi

echo ""
echo "===================================================================="
echo "✨ Setup complete!"
echo "👉 To activate the 3.5-inch screen, reboot the Raspberry Pi:"
echo "   sudo reboot"
echo ""
echo "💡 To test the live eyes right now:"
echo "   ~/aira/venv/bin/python device/aira_eyes.py"
echo "===================================================================="
