#!/usr/bin/env python3
"""
AIRA Audio Connect Helper - Mivi Play Edition
Connects the 'Mivi Play' Bluetooth speaker, sets it as the default output sink,
and verifies the USB soundcard microphone on Raspberry Pi 3B+.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time

try:
    from aira_tts import auto_connect_speaker, find_bluetooth_sink, speak
except ImportError:
    auto_connect_speaker = None
    find_bluetooth_sink = None
    speak = None


def main() -> None:
    print("=" * 62)
    print("🔊 AIRA Hardware Audio Setup (Mivi Play + USB Mic)")
    print("=" * 62)

    # 1. Check USB Microphone
    print("\n[1/3] Checking USB Microphone...")
    try:
        import sounddevice as sd
        devices = sd.query_devices()
        usb_in = None
        for idx, dev in enumerate(devices):
            if dev.get("max_input_channels", 0) > 0 and "usb" in dev.get("name", "").lower():
                usb_in = (idx, dev["name"])
                break

        if usb_in:
            print(f"  ✅ Found USB Mic: [{usb_in[0]}] {usb_in[1]}")
        else:
            print("  ⚠️ USB Mic not explicitly found, will use default system input.")
    except Exception as e:
        print(f"  ⚠️ Could not inspect audio input: {e}")

    # 2. Connect Mivi Play Bluetooth Speaker (disconnect Stone if previously auto-connected)
    print("\n[2/3] Connecting exclusively to Mivi Play Bluetooth Speaker...")
    if shutil.which("bluetoothctl"):
        try:
            devs = subprocess.run(["bluetoothctl", "devices"], capture_output=True, text=True, timeout=5)
            for line in devs.stdout.splitlines():
                if "stone" in line.lower() and "mivi" not in line.lower():
                    parts = line.split()
                    if len(parts) >= 3 and parts[0] == "Device":
                        stone_mac = parts[1]
                        print(f"  🔌 Disconnecting & untrusting Stone speaker ({stone_mac})...")
                        subprocess.run(["bluetoothctl", "disconnect", stone_mac], capture_output=True, timeout=5)
                        subprocess.run(["bluetoothctl", "untrust", stone_mac], capture_output=True, timeout=5)
        except Exception:
            pass

    sink = None
    if auto_connect_speaker:
        sink = auto_connect_speaker(preferred_keywords=("mivi play", "mivi"))
    else:
        # Fallback direct bluetoothctl check
        res = subprocess.run(["bluetoothctl", "devices"], capture_output=True, text=True)
        mac = None
        speaker_name = "Mivi Play"
        for keyword in ("mivi play", "mivi"):
            for line in res.stdout.splitlines():
                if keyword in line.lower():
                    parts = line.split()
                    if len(parts) >= 3 and parts[0] == "Device":
                        mac = parts[1]
                        speaker_name = " ".join(parts[2:])
                        break
            if mac:
                break

        if mac:
            print(f"  Connecting to {speaker_name} ({mac})...")
            subprocess.run(["bluetoothctl", "trust", mac], capture_output=True, text=True, timeout=5)
            subprocess.run(["bluetoothctl", "connect", mac], capture_output=True, text=True, timeout=12)
            time.sleep(2)

    # 3. Verify PipeWire sink & set as default
    print("\n[3/3] Setting Mivi Play as Default Audio Output...")
    try:
        target_sink = find_bluetooth_sink(("mivi play", "mivi")) if find_bluetooth_sink else None

        if target_sink:
            subprocess.run(["pactl", "set-default-sink", target_sink], check=True)
            subprocess.run(["pactl", "set-sink-volume", target_sink, "85%"], check=True)
            print(f"  ✅ Default Sink set to: {target_sink} (Volume: 85%)")
        else:
            print("  ⚠️ Mivi Play Bluetooth sink not yet visible.")
            print("     Make sure Mivi Play is turned ON, in pairing mode, or paired via bluetoothctl.")
    except Exception as e:
        print(f"  ⚠️ pactl error: {e}")

    # 4. Speak confirmation through Mivi Play
    print("\n📢 Playing confirmation audio through Mivi Play...")
    confirmation_text = "नमस्ते! आपका मिवी प्ले स्पीकर और यूएसबी माइक तैयार हैं।"
    if speak:
        speak(confirmation_text, voice_key="swara")
    else:
        subprocess.run(["espeak-ng", "-v", "hi+f3", "-s", "145", confirmation_text])

    print("\n" + "=" * 62)
    print("✨ Audio setup complete!")
    print("👉 Now start AIRA: python device/aira_chat.py")
    print("=" * 62 + "\n")


if __name__ == "__main__":
    main()
