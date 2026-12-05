#!/usr/bin/env bash
# ==============================================================================
# AIRA 3.5-inch Webapp Kiosk Launcher for Raspberry Pi 3B+
# Opens the Next.js Elder Simple View (http://localhost:3000/hi/elder)
# in full-screen kiosk mode scaled for 480x320 touch displays.
# ==============================================================================

TARGET_URL="${1:-http://localhost:3000/hi/elder}"

echo "🌸 Starting AIRA Web Kiosk on 3.5\" screen..."
echo "🔗 Target URL: $TARGET_URL"

# Disable screen blanking & power management
xset s off 2>/dev/null || true
xset -dpms 2>/dev/null || true
xset s noblank 2>/dev/null || true

# Hide mouse cursor when idle
if which unclutter >/dev/null 2>&1; then
  unclutter -idle 0.5 -root &
fi

# Launch Chromium in touch kiosk mode
if which chromium-browser >/dev/null 2>&1; then
  CHROME_BIN="chromium-browser"
elif which chromium >/dev/null 2>&1; then
  CHROME_BIN="chromium"
else
  echo "❌ Chromium browser not found. Install with: sudo apt install chromium-browser"
  exit 1
fi

$CHROME_BIN \
  --kiosk \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --fast \
  --fast-start \
  --disable-features=Translate \
  --touch-events=enabled \
  --force-device-scale-factor=0.85 \
  --window-size=480,320 \
  --window-position=0,0 \
  "$TARGET_URL"
