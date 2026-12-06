#!/usr/bin/env python3
"""
AIRA TTS Voice Engine (Raspberry Pi 3B+ Compatible)
Supports:
  1. Female Hindi & Hinglish: "hi-IN-SwaraNeural" (Neural, online, warm conversational elder-care tone)
  2. Female Indian English:   "en-IN-NeerjaNeural" (Neural, online, polite clear Indian accent)
  3. Female Hindi (Offline):  "hi_IN-priyamvada-medium" (Piper ONNX offline neural)
  4. Female Hindi (Fallback): "hi+f3" (espeak-ng offline, 0MB RAM)
  5. Female Eng-IN (Fallback): "en-in+f2" (espeak-ng offline, 0MB RAM)

Includes Bluetooth speaker silence padding (0.6s lead, 0.4s tail) so Bluetooth sinks (like Mivi Play or Stone 620)
do not clip initial syllables.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import threading
import time
import wave
from typing import Callable, Optional

VOICE_PROFILES = {
    "swara": {
        "engine": "edge",
        "voice": "hi-IN-SwaraNeural",
        "lang": "hi-IN / Hinglish",
        "description": "Female Hindi & Hinglish - Gold standard for conversational elder companion",
    },
    "neerja": {
        "engine": "edge",
        "voice": "en-IN-NeerjaNeural",
        "lang": "en-IN",
        "description": "Female Indian English - Clear, polite, natural cadence",
    },
    "priyamvada": {
        "engine": "piper",
        "model": "hi_IN-priyamvada-medium",
        "lang": "hi-IN",
        "description": "Female Hindi - Local offline neural ONNX model (~60MB)",
    },
    "espeak-hi": {
        "engine": "espeak",
        "voice": "hi+f3",
        "lang": "hi",
        "description": "Female Hindi - Offline zero-dependency instant fallback",
    },
    "espeak-en": {
        "engine": "espeak",
        "voice": "en-in+f2",
        "lang": "en-IN",
        "description": "Female Indian English - Offline zero-dependency instant fallback",
    },
}

DEFAULT_TMP_WAV = "/tmp/aira_tts_output.wav"
DEFAULT_PAD_WAV = "/tmp/aira_tts_padded.wav"
DEFAULT_KEEPALIVE_WAV = "/tmp/aira_bt_keepalive.wav"

_tts_playback_lock = threading.RLock()
_keepalive_running = False
_keepalive_thread: Optional[threading.Thread] = None
_trusted_bt_macs: set[str] = set()
_suspend_module_unloaded = False
_cached_bt_sink: Optional[str] = None
_cached_bt_sink_at = 0.0
_CACHE_DIR = "/tmp/aira_tts_cache" if sys.platform != "win32" else os.path.join(os.environ.get("TEMP", "."), "aira_tts_cache")


def _disable_pulse_idle_suspend() -> None:
    """Prevents PipeWire/PulseAudio from suspending the Bluetooth audio sink on idle."""
    global _suspend_module_unloaded
    if _suspend_module_unloaded or not shutil.which("pactl"):
        return
    _suspend_module_unloaded = True
    try:
        subprocess.run(
            ["pactl", "unload-module", "module-suspend-on-idle"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=2.0,
        )
    except Exception:
        pass


DEFAULT_SPEAKER_KEYWORDS = tuple(
    k.strip().lower()
    for k in os.environ.get("AIRA_SPEAKER_NAME", "mivi play,mivi").split(",")
    if k.strip()
) or ("mivi play", "mivi")


def _mac_to_sink_token(mac: str) -> str:
    return mac.strip().lower().replace(":", "_")


def _list_paired_bluetooth_devices() -> list[tuple[str, str]]:
    """Returns [(mac, name), ...] from bluetoothctl devices."""
    if not shutil.which("bluetoothctl"):
        return []
    try:
        res = subprocess.run(["bluetoothctl", "devices"], capture_output=True, text=True, check=True, timeout=5)
        devices: list[tuple[str, str]] = []
        for line in res.stdout.splitlines():
            parts = line.split()
            if len(parts) >= 3 and parts[0] == "Device":
                devices.append((parts[1], " ".join(parts[2:])))
        return devices
    except Exception:
        return []


def find_bluetooth_sink(preferred_keywords: tuple[str, ...] | None = None) -> str | None:
    """Finds active Bluetooth sink strictly matching preferred speaker (defaults to Mivi, ignoring Stone)."""
    if not shutil.which("pactl"):
        return None

    keywords = tuple(k.lower() for k in (preferred_keywords or DEFAULT_SPEAKER_KEYWORDS))
    devices = _list_paired_bluetooth_devices()
    preferred_tokens = [
        _mac_to_sink_token(mac)
        for mac, name in devices
        if any(kw in name.lower() for kw in keywords)
    ]
    blocked_tokens = [
        _mac_to_sink_token(mac)
        for mac, name in devices
        if "stone" in name.lower() and not any(kw in name.lower() for kw in keywords)
    ]

    try:
        proc = subprocess.run(["pactl", "list", "short", "sinks"], capture_output=True, text=True, check=True, timeout=4)
        bluez_sinks: list[str] = []
        for line in proc.stdout.splitlines():
            parts = line.split()
            if len(parts) >= 2 and "bluez_output" in parts[1].lower():
                bluez_sinks.append(parts[1])

        if not bluez_sinks:
            return None

        # 1. Exact MAC match for Mivi / preferred speaker
        for sink_name in bluez_sinks:
            low = sink_name.lower()
            if any(tok in low for tok in preferred_tokens):
                return sink_name

        # 2. If Mivi is paired, do NOT accidentally return Stone or another speaker
        if preferred_tokens:
            return None

        # 3. Fallback when bluetoothctl didn't list paired Mivi: skip known Stone MACs
        for sink_name in bluez_sinks:
            low = sink_name.lower()
            if not any(tok in low for tok in blocked_tokens):
                return sink_name
    except Exception:
        pass
    return None


def auto_connect_speaker(preferred_keywords: tuple[str, ...] | None = None) -> str | None:
    """Auto-connects to Mivi Play via bluetoothctl (disconnecting Stone if needed) and sets default sink."""
    _disable_pulse_idle_suspend()
    keywords = tuple(k.lower() for k in (preferred_keywords or DEFAULT_SPEAKER_KEYWORDS))

    sink = find_bluetooth_sink(keywords)
    if sink:
        if shutil.which("pactl"):
            subprocess.run(["pactl", "set-default-sink", sink], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        return sink

    if not shutil.which("bluetoothctl"):
        return None

    try:
        devices = _list_paired_bluetooth_devices()
        mac = None
        speaker_name = "Mivi Play"

        # Strictly look for preferred speaker (Mivi Play / Mivi)
        for keyword in keywords:
            for dev_mac, dev_name in devices:
                if keyword in dev_name.lower():
                    mac = dev_mac
                    speaker_name = dev_name
                    break
            if mac:
                break

        # Disconnect conflicting Stone speaker if currently stealing Bluetooth audio
        for dev_mac, dev_name in devices:
            if "stone" in dev_name.lower() and dev_mac != mac:
                subprocess.run(
                    ["bluetoothctl", "disconnect", dev_mac],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=5,
                )

        if mac:
            if mac not in _trusted_bt_macs:
                _trusted_bt_macs.add(mac)
                subprocess.run(["bluetoothctl", "trust", mac], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
            print(f"📡 Connecting to {speaker_name} ({mac})...")
            subprocess.run(["bluetoothctl", "connect", mac], capture_output=True, text=True, timeout=12)
            time.sleep(2)
            sink = find_bluetooth_sink(keywords)
            if sink:
                subprocess.run(["pactl", "set-default-sink", sink], check=False)
                subprocess.run(["pactl", "set-sink-volume", sink, "85%"], check=False)
                print(f"🔊 {speaker_name} connected as default audio sink: {sink}")
                return sink
    except Exception as e:
        print(f"Notice: Bluetooth speaker connect check: {e}", file=sys.stderr)

    return find_bluetooth_sink(keywords)


def _ensure_keepalive_wav(path: str = DEFAULT_KEEPALIVE_WAV) -> str:
    """Creates a 0.35s inaudible (-80dBFS) A2DP keep-alive WAV so Bluetooth speakers never sleep."""
    if os.path.exists(path):
        return path
    sr = 22050
    n_samples = int(sr * 0.35)
    frames = bytearray()
    for i in range(n_samples):
        # Smooth Hann envelope at +/- 3 LSB (~ -80 dBFS: completely silent to ears, non-zero PCM for A2DP)
        env = 0.5 * (1.0 - math.cos(2.0 * math.pi * i / max(1, n_samples - 1)))
        val = int(round(3.0 * env * math.sin(2.0 * math.pi * 40.0 * i / sr)))
        frames.extend(struct.pack("<h", val))
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(bytes(frames))
    return path


def start_speaker_keepalive(
    interval_sec: float | None = None,
    should_skip_fn: Optional[Callable[[], bool]] = None,
) -> None:
    """
    Starts a background monitor that:
      1. Auto-reconnects Mivi Play immediately if Bluetooth drops
      2. Sends a silent -80dBFS A2DP frame every ~20s so Mivi Play hardware never auto-powers off
    """
    global _keepalive_running, _keepalive_thread
    if _keepalive_running or sys.platform != "linux":
        return

    if interval_sec is None:
        try:
            interval_sec = float(os.environ.get("AIRA_SPEAKER_KEEPALIVE_SEC", "20"))
        except ValueError:
            interval_sec = 20.0
    interval_sec = max(8.0, float(interval_sec))

    _keepalive_running = True
    try:
        keep_wav = _ensure_keepalive_wav()
    except Exception:
        keep_wav = None

    def _keepalive_loop() -> None:
        was_connected = bool(find_bluetooth_sink())
        while _keepalive_running:
            try:
                sink = find_bluetooth_sink()
                if not sink:
                    if was_connected:
                        print("📡 Bluetooth speaker disconnected — reconnecting automatically...")
                        was_connected = False
                    sink = auto_connect_speaker()
                    if sink:
                        was_connected = True
                else:
                    was_connected = True

                if sink and keep_wav and shutil.which("paplay"):
                    paused = bool(should_skip_fn and should_skip_fn())
                    if not paused and _tts_playback_lock.acquire(blocking=False):
                        try:
                            subprocess.run(
                                ["paplay", "-d", sink, keep_wav],
                                stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL,
                                timeout=4.0,
                            )
                        finally:
                            _tts_playback_lock.release()
            except Exception:
                pass

            # Interruptible sleep
            deadline = time.monotonic() + interval_sec
            while _keepalive_running and time.monotonic() < deadline:
                time.sleep(0.5)

    _keepalive_thread = threading.Thread(target=_keepalive_loop, daemon=True)
    _keepalive_thread.start()


def stop_speaker_keepalive() -> None:
    global _keepalive_running
    _keepalive_running = False


# Aliases for backwards compatibility
find_stone620_sink = find_bluetooth_sink
auto_connect_stone620 = auto_connect_speaker


def pad_wav(src_path: str, dst_path: str, lead_sec: float = 0.6, tail_sec: float = 0.4) -> None:
    """Add silence before and after speech so Bluetooth speakers do not clip audio."""
    with wave.open(src_path, "rb") as src:
        params = src.getparams()
        nchannels = params.nchannels
        sampwidth = params.sampwidth
        framerate = params.framerate
        src_frames = src.readframes(params.nframes)

    lead_frames = int(framerate * lead_sec)
    tail_frames = int(framerate * tail_sec)
    silence_byte = b"\x00" * sampwidth * nchannels

    with wave.open(dst_path, "wb") as dst:
        dst.setparams(params)
        dst.writeframes(silence_byte * lead_frames)
        dst.writeframes(src_frames)
        dst.writeframes(silence_byte * tail_frames)


def play_audio(wav_path: str, sink: str | None = None) -> None:
    """Plays audio through PipeWire/Pulse (paplay) or ALSA (aplay), prioritizing Mivi Play / Bluetooth."""
    global _cached_bt_sink, _cached_bt_sink_at
    with _tts_playback_lock:
        now = time.monotonic()
        if sink:
            target_sink = sink
        elif _cached_bt_sink and (now - _cached_bt_sink_at) < 8.0:
            target_sink = _cached_bt_sink
        else:
            target_sink = auto_connect_speaker()
            _cached_bt_sink = target_sink
            _cached_bt_sink_at = now

        if shutil.which("paplay"):
            cmd = ["paplay"]
            if target_sink:
                cmd.extend(["-d", target_sink])
            cmd.append(wav_path)
        elif shutil.which("aplay"):
            cmd = ["aplay", wav_path]
        else:
            print(f"Error: Neither paplay nor aplay is available to play {wav_path}", file=sys.stderr)
            return

        try:
            subprocess.run(cmd, check=True)
        except subprocess.CalledProcessError as err:
            _cached_bt_sink = None
            print(f"Audio playback error: {err}", file=sys.stderr)


async def synth_edge_tts(text: str, voice: str, out_wav: str) -> bool:
    """Synthesize speech using Microsoft Neural Edge TTS."""
    try:
        import edge_tts
    except ImportError:
        print("edge-tts is not installed. Run: pip install edge-tts", file=sys.stderr)
        return False

    out_mp3 = out_wav.replace(".wav", ".mp3")
    communicate = edge_tts.Communicate(text, voice)
    await communicate.save(out_mp3)

    # Prefer lightweight mpg123 (~3-5x faster on Pi 3B+ than cold-starting ffmpeg)
    if shutil.which("mpg123"):
        subprocess.run(
            ["mpg123", "-q", "-w", out_wav, out_mp3],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
        )
    elif shutil.which("ffmpeg"):
        subprocess.run(
            ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", out_mp3, "-ar", "22050", "-ac", "1", out_wav],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
        )
    else:
        # Fallback copy
        shutil.copy(out_mp3, out_wav)

    return os.path.exists(out_wav)


def synth_piper_tts(text: str, model_name: str, out_wav: str) -> bool:
    """Synthesize speech using Piper local ONNX model."""
    models_dir = os.path.expanduser("~/aira/models")
    onnx_path = os.path.join(models_dir, f"{model_name}.onnx")

    if not os.path.exists(onnx_path):
        print(f"Piper model not found at {onnx_path}.", file=sys.stderr)
        print(f"Download with: python aira_tts.py download-piper --model {model_name}", file=sys.stderr)
        return False

    # Check for piper CLI or python piper
    if shutil.which("piper"):
        p = subprocess.Popen(
            ["piper", "--model", onnx_path, "--output_file", out_wav],
            stdin=subprocess.PIPE,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
        )
        _, err = p.communicate(input=text)
        return p.returncode == 0
    else:
        # Fallback to python piper module
        try:
            from piper import PiperVoice
            voice = PiperVoice.load(onnx_path)
            with wave.open(out_wav, "wb") as wav_file:
                voice.synthesize(text, wav_file)
            return True
        except ImportError:
            print("Piper CLI or python module not installed. Run: pip install piper-tts", file=sys.stderr)
            return False


def synth_espeak(text: str, voice_code: str, out_wav: str) -> bool:
    """Synthesize speech using lightweight local espeak-ng."""
    cmd = ["espeak-ng", "-v", voice_code, "-s", "145", "-p", "65", "-w", out_wav, text]
    try:
        subprocess.run(cmd, check=True)
        return True
    except subprocess.CalledProcessError as err:
        print(f"espeak-ng error: {err}", file=sys.stderr)
        return False


def clean_text_for_tts(text: str) -> str:
    """Cleans text for natural audio synthesis without markdown or emojis."""
    if not text:
        return ""
    text = re.sub(r"[*_#`~>\[\]\(\)]", " ", text)
    text = re.sub(r"[\U00010000-\U0010ffff]", "", text)
    text = re.sub(r"[\u2600-\u27BF]", "", text)
    text = re.sub(r"^\s*[-•]\s*", "", text, flags=re.MULTILINE)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _cache_path_for(text: str, voice_key: str) -> str:
    digest = hashlib.md5(f"{voice_key.lower()}::{text}".encode("utf-8")).hexdigest()
    return os.path.join(_CACHE_DIR, f"{digest}.wav")


def _synthesize_to_padded_wav(
    text: str,
    voice_key: str,
    dst_wav: str,
    lead_sec: float = 0.16,
    tail_sec: float = 0.12,
) -> bool:
    profile = VOICE_PROFILES.get(voice_key.lower())
    if not profile:
        return False
    engine = profile["engine"]
    raw_wav = DEFAULT_TMP_WAV
    success = False

    if engine == "edge":
        try:
            success = asyncio.run(synth_edge_tts(text, profile["voice"], raw_wav))
        except Exception as e:
            print(f"Edge TTS online synthesis failed ({e}). Falling back to local offline...", file=sys.stderr)
            fallback_voice = "espeak-hi" if "hi" in profile["lang"].lower() or "hinglish" in profile["lang"].lower() else "espeak-en"
            return _synthesize_to_padded_wav(text, fallback_voice, dst_wav, lead_sec=lead_sec, tail_sec=tail_sec)
    elif engine == "piper":
        success = synth_piper_tts(text, profile["model"], raw_wav)
    elif engine == "espeak":
        success = synth_espeak(text, profile["voice"], raw_wav)

    if not success or not os.path.exists(raw_wav):
        return False

    try:
        pad_wav(raw_wav, dst_wav, lead_sec=lead_sec, tail_sec=tail_sec)
    except Exception:
        shutil.copy(raw_wav, dst_wav)
    return os.path.exists(dst_wav)


def precache_phrase(
    text: str,
    voice_key: str = "swara",
    lead_sec: float = 0.16,
    tail_sec: float = 0.12,
) -> Optional[str]:
    """Pre-synthesizes short recurring prompts (like wake ack) for instant <30ms playback."""
    clean = clean_text_for_tts(text)
    if not clean:
        return None
    os.makedirs(_CACHE_DIR, exist_ok=True)
    cached = _cache_path_for(clean, voice_key)
    if os.path.exists(cached) and os.path.getsize(cached) > 512:
        return cached
    tmp_out = f"{cached}.tmp"
    if _synthesize_to_padded_wav(clean, voice_key, tmp_out, lead_sec=lead_sec, tail_sec=tail_sec):
        os.replace(tmp_out, cached)
        return cached
    return None


def speak(
    text: str,
    voice_key: str = "swara",
    sink: str | None = None,
    lead_sec: float = 0.16,
    tail_sec: float = 0.12,
    use_cache: bool = True,
) -> bool:
    """Synthesizes text and plays it through the Bluetooth speaker with low latency."""
    text = clean_text_for_tts(text)
    if not text:
        return False
    profile = VOICE_PROFILES.get(voice_key.lower())
    if not profile:
        print(f"Unknown voice profile '{voice_key}'. Available: {list(VOICE_PROFILES.keys())}", file=sys.stderr)
        return False

    # Fast-path cached short phrases (e.g., wake ack "हाँ जी, बताइए?")
    if use_cache and len(text) <= 60:
        cached = _cache_path_for(text, voice_key)
        if os.path.exists(cached) and os.path.getsize(cached) > 512:
            play_audio(cached, sink=sink)
            return True

    pad_wav_path = DEFAULT_PAD_WAV
    print(f"🔊 Synthesizing [{profile['lang']}] using '{voice_key}'...")
    print(f"   Text: \"{text}\"")

    if not _synthesize_to_padded_wav(text, voice_key, pad_wav_path, lead_sec=lead_sec, tail_sec=tail_sec):
        print("Synthesis failed to create audio file.", file=sys.stderr)
        return False

    if use_cache and len(text) <= 60:
        try:
            os.makedirs(_CACHE_DIR, exist_ok=True)
            shutil.copy(pad_wav_path, _cache_path_for(text, voice_key))
        except Exception:
            pass

    play_audio(pad_wav_path, sink=sink)
    return True


def download_piper_model(model_name: str = "hi_IN-priyamvada-medium") -> bool:
    """Downloads the Priyamvada Hindi Female ONNX model from Hugging Face."""
    models_dir = os.path.expanduser("~/aira/models")
    os.makedirs(models_dir, exist_ok=True)

    base_url = "https://huggingface.co/rhasspy/piper-voices/resolve/main"
    if model_name == "hi_IN-priyamvada-medium":
        subpath = "hi/hi_IN/priyamvada/medium"
    else:
        print(f"Unknown model name {model_name}", file=sys.stderr)
        return False

    onnx_file = f"{model_name}.onnx"
    json_file = f"{model_name}.onnx.json"

    onnx_url = f"{base_url}/{subpath}/{onnx_file}"
    json_url = f"{base_url}/{subpath}/{json_file}"

    out_onnx = os.path.join(models_dir, onnx_file)
    out_json = os.path.join(models_dir, json_file)

    print(f"📥 Downloading {onnx_file} to {models_dir}...")
    subprocess.run(["wget", "-q", "--show-progress", "-O", out_onnx, onnx_url], check=True)
    print(f"📥 Downloading {json_file}...")
    subprocess.run(["wget", "-q", "--show-progress", "-O", out_json, json_url], check=True)

    print(f"✅ Successfully downloaded {model_name} to {models_dir}!")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="AIRA Voice Synthesis & Audio Test Tool")
    subparsers = parser.add_subparsers(dest="command")

    # List voices command
    subparsers.add_parser("voices", help="List available female English, Hindi, and Hinglish voice profiles")

    # Speak command
    speak_cmd = subparsers.add_parser("speak", help="Speak text through the speaker")
    speak_cmd.add_argument("--voice", "-v", default="swara", choices=list(VOICE_PROFILES.keys()), help="Voice profile name")
    speak_cmd.add_argument("--text", "-t", required=True, help="Text to speak")
    speak_cmd.add_argument("--sink", "-s", help="PulseAudio/PipeWire sink name or index")

    # Test demo command
    test_cmd = subparsers.add_parser("test-all", help="Test demo phrases in English, Hindi, and Hinglish")
    test_cmd.add_argument("--sink", "-s", help="PulseAudio/PipeWire sink name or index")

    # Download Piper command
    down_cmd = subparsers.add_parser("download-piper", help="Download offline Piper Hindi female model")
    down_cmd.add_argument("--model", default="hi_IN-priyamvada-medium", help="Piper model name")

    args = parser.parse_args()

    if args.command == "voices":
        print("\n=== AIRA Female Voice Profiles ===")
        for key, info in VOICE_PROFILES.items():
            print(f"• {key:12} [{info['lang']:18}] : {info['description']}")
        print()
    elif args.command == "download-piper":
        download_piper_model(args.model)
    elif args.command == "test-all":
        print("\n--- 1. Testing English (Female: Neerja) ---")
        speak("Hello! I am Aira, your personal health and companion assistant.", voice_key="neerja", sink=args.sink)

        print("\n--- 2. Testing Hindi (Female: Swara) ---")
        speak("नमस्ते! मैं आइरा हूँ, आपकी देखभाल और सेहत की साथी।", voice_key="swara", sink=args.sink)

        print("\n--- 3. Testing Hinglish (Female: Swara) ---")
        speak("Good morning Dadi! Aapki BP ki medicine lene ka time ho gaya hai.", voice_key="swara", sink=args.sink)
    elif args.command == "speak":
        speak(args.text, voice_key=args.voice, sink=args.sink)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
