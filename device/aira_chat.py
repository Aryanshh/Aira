#!/usr/bin/env python3
"""
AIRA Professional Conversational Voice Companion (Raspberry Pi 3B+)
Fully Synchronized with AIRA Webapp (FastAPI + Next.js):
  1. Webapp Synchronization (FastAPI Backend):
     - Authenticates using Elder Access Code (AIRA-7K3Q) & PIN (1234).
     - Pulls Elder Profile (Dadaji / Ramesh Sharma).
     - Real-time Medicine Schedules & Timings (/api/v1/elders/me/doses).
     - Doctor Details & Outbound Calling (/api/v1/elders/me/contacts).
     - Safety-Critical Emergency SOS (/api/v1/elders/me/sos).
  2. Scheduled Medicine Alarms & 3-in-1 Confirmation System:
     - Plays gentle alarm chime at scheduled dose time.
     - Speaks warm reminder on Mivi Play: medicine name, strength & instructions.
     - Auto-listens for 7 seconds to hear confirmation ("हाँ ले ली" / "Yes").
     - Also supports manual [Enter] push-to-talk confirmation anytime.
     - Automatically marks dose TAKEN in webapp (instant green checkmark!).
     - 5-minute repeated gentle re-prompts until confirmed or snoozed.
  3. High-Accuracy Speech Intelligence via Gemini 1.5/2.0 Flash:
     - Independent audio transcription step (zero history hallucination).
     - Strict alternating conversational turns (user -> model).
     - Explicit unclear-audio notification (never repeats old turns).
     - Real-time webapp context injection into AI personality.
  4. Audio Hardware:
     - AUX Microphone on USB Sound Card (44100 Hz / ALSA auto-rate).
     - Mivi Play Bluetooth Speaker via edge-tts (Swara Neural) with silence padding.
"""

from __future__ import annotations

import argparse
import base64
import datetime
import http.client
import json
import math
import os
import queue
import random
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from typing import Any, Dict, List, Optional, Tuple

try:
    import audioop
except ImportError:
    audioop = None

try:
    import numpy as np
    import sounddevice as sd
except ImportError:
    np = None
    sd = None

try:
    from vosk import KaldiRecognizer, Model
except ImportError:
    KaldiRecognizer = None
    Model = None

# Modular TTS engine from aira_tts
try:
    from aira_tts import (
        auto_connect_speaker,
        precache_phrase,
        speak as tts_speak,
        start_speaker_keepalive,
        stop_speaker_keepalive,
    )
except ImportError:
    auto_connect_speaker = None
    precache_phrase = None
    tts_speak = None
    start_speaker_keepalive = None
    stop_speaker_keepalive = None

# Webapp API Client & boot helpers
try:
    from aira_client import (
        AiraApiClient,
        DEFAULT_API_URL,
        append_console_log,
        consume_touch_stop,
        consume_touch_wake,
        get_api_client,
        load_aira_env,
        reset_console_log,
        set_live_status,
        set_recording_state,
        wait_for_internet_and_backend,
    )
except ImportError:
    AiraApiClient = None  # type: ignore
    DEFAULT_API_URL = "https://aira-api-xszs.onrender.com"
    append_console_log = lambda line: None  # noqa: E731
    consume_touch_stop = lambda: False  # noqa: E731
    consume_touch_wake = lambda: False  # noqa: E731
    get_api_client = None  # type ignore
    load_aira_env = lambda: []  # noqa: E731
    reset_console_log = lambda header=None: None  # noqa: E731
    set_live_status = lambda text: None  # noqa: E731
    set_recording_state = lambda active: None  # noqa: E731
    wait_for_internet_and_backend = lambda *a, **kw: False  # noqa: E731

# Optional 2-wire physical push-button GPIO support
try:
    from aira_button import (
        DEFAULT_BUTTON_GPIO,
        DEFAULT_SOS_GPIO,
        PushButtonWatcher,
        gpio_to_physical_pin,
        parse_button_gpio,
    )
except ImportError:
    DEFAULT_BUTTON_GPIO = 26
    DEFAULT_SOS_GPIO = 5
    PushButtonWatcher = None  # type: ignore
    gpio_to_physical_pin = lambda pin: None  # noqa: E731
    parse_button_gpio = lambda raw, default=26: None  # noqa: E731

# Load .env configuration immediately so defaults (Vosk model, API URL, keys) resolve cleanly
load_aira_env()


class _StdoutLogTee:
    """Mirrors complete stdout/stderr lines into /tmp/aira_console.log for the 3.5\" CMD view."""

    def __init__(self, orig_stream: Any) -> None:
        self._orig = orig_stream
        self._buf = ""

    def write(self, data: str) -> int:
        written = self._orig.write(data)
        if not data:
            return written
        # Ignore \r live progress spinner updates (handled via set_live_status)
        if data.startswith("\r") and "\n" not in data:
            return written
        self._buf += data
        while "\n" in self._buf:
            line, self._buf = self._buf.split("\n", 1)
            line = line.split("\r")[-1].strip()
            if line:
                append_console_log(line)
        return written

    def flush(self) -> None:
        self._orig.flush()

    def isatty(self) -> bool:
        return bool(getattr(self._orig, "isatty", lambda: False)())

    def __getattr__(self, name: str) -> Any:
        return getattr(self._orig, name)


_tee_installed = False


def _install_console_tee() -> None:
    """Installs stdout/stderr tee once so all boot & voice logs stream live to 3.5\" screen."""
    global _tee_installed
    if _tee_installed:
        return
    _tee_installed = True
    try:
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(line_buffering=True)
    except Exception:
        pass
    if not os.environ.get("AIRA_BOOT_LOG_ACTIVE"):
        reset_console_log()
    sys.stdout = _StdoutLogTee(sys.stdout)  # type: ignore[assignment]
    sys.stderr = _StdoutLogTee(sys.stderr)  # type: ignore[assignment]


def get_best_vosk_model_path(requested: str | None = None) -> str:
    """Auto-detects the best available Vosk model for offline fallback."""
    if requested and os.path.exists(requested):
        return requested
    env_m = os.environ.get("AIRA_VOSK_MODEL")
    if env_m and os.path.exists(env_m):
        return env_m

    candidates = [
        os.path.expanduser("~/aira/models/vosk-model-small-hi-0.22"),
        os.path.expanduser("~/aira/models/vosk-model-small-en-in-0.4"),
        os.path.expanduser("~/aira/models/vosk-model-small-en-us-0.15"),
        os.path.expanduser("~/Desktop/vosk-model-small-hi-0.22"),
        os.path.expanduser("~/Desktop/vosk-model-small-en-in-0.4"),
        os.path.expanduser("~/Desktop/vosk-model-small-en-us-0.15"),
    ]
    for c in candidates:
        if os.path.isdir(c):
            return c
    return candidates[0]


TARGET_RATE = 16000
DEFAULT_MODEL = get_best_vosk_model_path()
DEFAULT_VOICE = "swara"
DEFAULT_MIC_GAIN = float(os.environ.get("AIRA_MIC_GAIN", "2.5"))
DEFAULT_QUERY_WAV = "/tmp/aira_query.wav" if sys.platform != "win32" else os.path.join(os.environ.get("TEMP", "."), "aira_query.wav")
CHIME_WAV = "/tmp/aira_alarm_chime.wav" if sys.platform != "win32" else os.path.join(os.environ.get("TEMP", "."), "aira_alarm_chime.wav")

# Audio lock to prevent reminder thread and chat loop from speaking simultaneously
_audio_lock = threading.Lock()
# Microphone lock + yield event so alarm daemon & wake listener never open USB mic simultaneously
_mic_lock = threading.Lock()
_alarm_mic_requested = threading.Event()


# Clean family jokes for elders in Hindi
HINDI_JOKES = [
    "टीचर ने छात्र से पूछा: बताओ न्यूटन का चौथा नियम क्या है? छात्र बोला: जब कॉलेज में ठंड बढ़े, तो क्लास बंद करके धूप में बैठ जाओ!",
    "एक मरीज़ ने डॉक्टर से कहा: डॉक्टर साहब, जब मैं चाय पीता हूँ तो मेरी आँख में दर्द होता है। डॉक्टर बोले: अगली बार चम्मच बाहर निकाल कर चाय पीजिए!",
    "पप्पू ने दोस्त से पूछा: तुम्हारी घड़ी तो बहुत बढ़िया है, कितने की है? दोस्त बोला: यह तो मुझे दौड़ प्रतियोगिता में मिली थी। पप्पू: अरे वाह, कितने लोग दौड़े थे? दोस्त: बस दो लोग, एक मैं और दूसरा घड़ी की दुकान का मालिक!",
    "बेटा: पिताजी, आज हमारे मास्टर जी ने पूछा कि ताजमहल किसने बनवाया? पिता: तो तुमने क्या कहा? बेटा: मैंने बोल दिया कि कारीगरों ने!",
]

# Wake-word phonetic variations (English, Hinglish & Devanagari Hindi)
HEADS = ["hey", "hay", "hi", "hello", "ok", "okay", "namaste", "suno", "arey", "he", "oye", "ha"]
STRONG_NAMES = ["aira", "airah", "ayra", "eira", "aaira"]
NAMES = STRONG_NAMES + ["ira", "era", "aria", "arya", "aera", "ayara", "area", "added", "ida"]
DEVANAGARI_WAKE = [
    "आइरा", "आयरा", "ऐरा", "इरा", "ईरा", "एरा", "आएरा", "अयरा", "एयरा", "अइरा", "आरा", "एयर",
    "हे आइरा", "नमस्ते आइरा", "सुनो आइरा", "हाय आइरा", "है आइरा", "हेलो आइरा",
    "नमस्ते", "नमस्कार", "सुनो", "हेलो", "हलो", "प्रणाम",
]


def heard_wake_word(text: str) -> bool:
    """Fuzzy matching for 'Hey Aira' in English, Hinglish, and Devanagari Hindi."""
    raw = text.strip()
    if not raw:
        return False

    for w in DEVANAGARI_WAKE:
        if w in raw:
            return True

    deva_heads = ["हे", "हाय", "है", "हलो", "हेलो", "नमस्ते", "नमस्कार", "सुनो", "अरे", "ओ"]
    deva_names = ["आइरा", "आयरा", "ऐरा", "इरा", "ईरा", "एरा", "आएरा", "अयरा", "एयरा", "अइरा", "आरा", "एयर"]
    tokens_deva = raw.split()
    for tok in tokens_deva:
        if tok in deva_names:
            return True
    for i, tok in enumerate(tokens_deva):
        if tok in deva_heads and i + 1 < len(tokens_deva) and tokens_deva[i + 1] in deva_names:
            return True

    cleaned = re.sub(r"[^a-zA-Z\s]", " ", raw.lower())
    cleaned = re.sub(r"\b(i|ay|ai)\s+(ra|rah)\b", "aira", cleaned)
    tokens = [w for w in cleaned.split() if w]
    if not tokens:
        return False

    for i, tok in enumerate(tokens):
        if tok in STRONG_NAMES:
            return True
        if tok in HEADS and i + 1 < len(tokens):
            nxt = tokens[i + 1]
            if nxt in NAMES or nxt.startswith("air") or nxt.startswith("ayr"):
                return True

    return False


def poll_terminal_trigger() -> str | None:
    """
    Non-blocking check for interactive terminal input.
    Returns None if nothing pressed, '' for bare Enter/Space, or typed text string.
    Safely returns None when running headless (e.g. systemd service without TTY).
    """
    try:
        if not sys.stdin or not sys.stdin.isatty():
            return None
        if sys.platform != "win32":
            import select
            if sys.stdin in select.select([sys.stdin], [], [], 0.0)[0]:
                line = sys.stdin.readline()
                return line.strip() if line else None
        else:
            import msvcrt
            if msvcrt.kbhit():
                ch = msvcrt.getwch()
                if ch in ("\r", "\n", " "):
                    return ""
                if ch in ("\x00", "\xe0"):
                    # Discard extended scan code (arrow keys, etc.)
                    if msvcrt.kbhit():
                        msvcrt.getwch()
                    return None
                sys.stdout.write(ch)
                sys.stdout.flush()
                rest = sys.stdin.readline()
                return (ch + rest).strip()
    except Exception:
        pass
    return None


def check_manual_wake_trigger() -> bool:
    """Non-blocking check if user pressed Enter/Space in an attached terminal."""
    try:
        if not sys.stdin or not sys.stdin.isatty():
            return False
        if sys.platform != "win32":
            import select
            if sys.stdin in select.select([sys.stdin], [], [], 0.0)[0]:
                sys.stdin.readline()
                return True
        else:
            import msvcrt
            if msvcrt.kbhit():
                ch = msvcrt.getwch()
                return ch in ("\r", "\n", " ")
    except Exception:
        pass
    return False


def ensure_alsa_mic_volume() -> None:
    """Un-mutes and boosts USB / Boya mic gain in both ALSA and PipeWire/PulseAudio."""
    if sys.platform == "win32":
        return

    if shutil.which("amixer"):
        for card in (2, 1, 0, 3, "Device", "Audio", "PnP"):
            for ctrl in ("Mic", "Capture", "Internal Mic", "Digital"):
                try:
                    subprocess.run(
                        ["amixer", "-c", str(card), "sset", ctrl, "100%", "cap", "unmute"],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                except Exception:
                    pass
            # Enable USB soundcard hardware Auto Gain Control if supported (crucial for Boya lapel mics)
            try:
                subprocess.run(
                    ["amixer", "-c", str(card), "sset", "Auto Gain Control", "on"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            except Exception:
                pass

    if shutil.which("pactl"):
        try:
            subprocess.run(["pactl", "set-source-mute", "@DEFAULT_SOURCE@", "0"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            subprocess.run(["pactl", "set-source-volume", "@DEFAULT_SOURCE@", "115%"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            proc = subprocess.run(["pactl", "list", "short", "sources"], capture_output=True, text=True, check=False)
            for line in proc.stdout.splitlines():
                parts = line.split()
                if len(parts) >= 2 and "usb" in parts[1].lower() and ".monitor" not in parts[1].lower():
                    subprocess.run(["pactl", "set-source-mute", parts[1], "0"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    subprocess.run(["pactl", "set-source-volume", parts[1], "120%"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    subprocess.run(["pactl", "set-default-source", parts[1]], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception:
            pass


def find_usb_input_device(hint: str | int | None = None) -> int | str | None:
    """Finds or auto-detects USB soundcard / Boya mic input device by priority."""
    if hint is not None:
        try:
            return int(hint)
        except ValueError:
            return hint
    if sd is None:
        return None

    devices = sd.query_devices()
    # Priority groups: specific USB / Boya adapters first, generic mic keywords second
    priority_groups = [
        ("boya", "usb pnp", "c-media", "ab13x", "uac"),
        ("usb", "sound card", "microphone", "mic", "audio"),
    ]
    for keywords in priority_groups:
        for idx, dev in enumerate(devices):
            if dev.get("max_input_channels", 0) > 0:
                name = dev.get("name", "").lower()
                if any(k in name for k in keywords):
                    return idx

    default_in = sd.default.device[0]
    return default_in if default_in >= 0 else None


def clean_text_for_tts(text: str) -> str:
    """Cleans text for natural audio synthesis without markdown or emojis."""
    if not text:
        return ""
    text = re.sub(r"https?://\S+", "", text)
    text = re.sub(r"[*_#`~>\[\]\(\)]", " ", text)
    text = re.sub(r"[\U00010000-\U0010ffff]", "", text)
    text = re.sub(r"[\u2600-\u27BF]", "", text)
    text = re.sub(r"^\s*[-•]\s*", "", text, flags=re.MULTILINE)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def speak_aira(text: str, voice: str = DEFAULT_VOICE, sink: str | None = None) -> None:
    """Speaks through aira_tts engine with Bluetooth padding under mutual exclusion."""
    clean = clean_text_for_tts(text)
    if not clean:
        return

    with _audio_lock:
        if tts_speak:
            tts_speak(clean, voice_key=voice, sink=sink)
            return

        tmp_wav = "/tmp/aira_speak_tmp.wav"
        v = "hi+f3" if voice in ("swara", "priyamvada", "espeak-hi") else "en-us"
        subprocess.run(["espeak-ng", "-v", v, "-s", "145", "-p", "60", "-w", tmp_wav, clean], check=True)
        if shutil.which("paplay"):
            subprocess.run(["paplay", tmp_wav], check=True)


def generate_and_play_alarm_chime(sink: str | None = None) -> None:
    """Generates a pleasant two-tone chime (C5 -> E5) for medicine reminders."""
    try:
        sr = 16000
        dur_per_tone = 0.22
        t = np.linspace(0, dur_per_tone, int(sr * dur_per_tone), endpoint=False)
        tone1 = 0.3 * np.sin(2 * np.pi * 523.25 * t)  # C5
        tone2 = 0.3 * np.sin(2 * np.pi * 659.25 * t)  # E5
        combined = np.concatenate([tone1, tone2])
        # Smooth fade out
        fade = np.linspace(1.0, 0.05, len(combined))
        audio_i16 = (combined * fade * 32767).astype(np.int16)

        with wave.open(CHIME_WAV, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(audio_i16.tobytes())

        with _audio_lock:
            if shutil.which("paplay"):
                cmd = ["paplay"]
                if sink:
                    cmd.extend(["-d", str(sink)])
                cmd.append(CHIME_WAV)
                subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            elif sd is not None:
                sd.play(audio_i16, samplerate=sr)
                sd.wait()
    except Exception:
        pass


def get_time_string_hindi() -> str:
    """Formats current local time in conversational Hindi."""
    now = datetime.datetime.now()
    hour = now.hour
    minute = now.minute

    period = "सुबह"
    if 12 <= hour < 16:
        period = "दोपहर"
    elif 16 <= hour < 20:
        period = "शाम"
    elif hour >= 20 or hour < 4:
        period = "रात"

    display_hour = hour % 12
    if display_hour == 0:
        display_hour = 12

    if minute == 0:
        return f"अभी {period} के पूरे {display_hour} बजे हैं।"
    elif minute == 15:
        return f"अभी {period} के सवा {display_hour} बजे हैं।"
    elif minute == 30:
        return f"अभी {period} के साढ़े {display_hour} बजे हैं।"
    elif minute == 45:
        next_hour = (display_hour % 12) + 1
        return f"अभी {period} के पौने {next_hour} बजे हैं।"
    else:
        return f"अभी {period} के {display_hour} बजकर {minute} मिनट हुए हैं।"


def get_date_string_hindi() -> str:
    """Formats today's date and weekday in Hindi."""
    now = datetime.datetime.now()
    days = {0: "सोमवार", 1: "मंगलवार", 2: "बुधवार", 3: "गुरुवार", 4: "शुक्रवार", 5: "शनिवार", 6: "रविवार"}
    months = {
        1: "जनवरी", 2: "फ़रवरी", 3: "मार्च", 4: "अप्रैल", 5: "मई", 6: "जून",
        7: "जुलाई", 8: "अगस्त", 9: "सितंबर", 10: "अक्टूबर", 11: "नवंबर", 12: "दिसंबर",
    }
    weekday = days.get(now.weekday(), "")
    month_name = months.get(now.month, "")
    return f"आज {weekday}, {now.day} {month_name} है।"


def get_proactive_greeting(client: Optional[AiraApiClient] = None) -> str:
    """
    Generates bilingual (English + Hindi) bootup announcement.
    """
    return (
        "Hey, this is Aira, your personal medical assistant. "
        "नमस्ते, मैं आइरा हूँ, आपकी पर्सनल मेडिकल असिस्टेंट। "
        "Reach out to me for anything and everything. "
        "किसी भी चीज़ और हर बात के लिए मुझे कभी भी बुलाइए।"
    )


def _format_dose_brief(dose: Dict[str, Any]) -> str:
    name = (dose.get("medicine_name") or "medicine").strip()
    t_raw = (dose.get("scheduled_time") or "")[:5]
    return f"{name} at {t_raw}" if t_raw else name


def get_startup_medicine_briefing(client: Optional[AiraApiClient]) -> Tuple[str, List[str]]:
    """
    Builds post-greeting spoken briefing covering:
      1. Today's scheduled medicines & status (taken, left, missed/skipped)
      2. Low-stock restock alerts + offer to message Vasundhra Medicos
    Returns (spoken_text, low_stock_medicine_names).
    """
    if not client:
        return ("", [])

    parts: List[str] = []
    breakdown = client.get_today_dose_breakdown()
    taken = breakdown["taken"]
    left = breakdown["left"]
    other = breakdown["other"]
    total = len(taken) + len(left) + len(other)

    if total == 0:
        parts.append(
            "Today's medicine schedule: you have no medicines scheduled today. "
            "आज कोई दवाई निर्धारित नहीं है।"
        )
    else:
        status_segments = []
        if taken:
            taken_names = ", ".join(_format_dose_brief(d) for d in taken[:3])
            status_segments.append(f"{len(taken)} taken: {taken_names}")
        else:
            status_segments.append("0 taken")

        if left:
            left_names = ", ".join(_format_dose_brief(d) for d in left[:3])
            status_segments.append(f"{len(left)} left: {left_names}")
        else:
            status_segments.append("0 left")

        if other:
            other_names = ", ".join(
                f"{_format_dose_brief(d)} ({d.get('status', 'other')})" for d in other[:2]
            )
            status_segments.append(f"{len(other)} missed or skipped: {other_names}")

        parts.append(
            f"Today's medicine schedule, {total} total: "
            + "; ".join(status_segments)
            + f". आज कुल {total} दवाइयों में से {len(taken)} ले ली गई हैं, और {len(left)} बाकी हैं।"
        )

    low_meds = client.get_low_stock_medicines()
    low_names: List[str] = []
    if low_meds:
        stock_phrases: List[str] = []
        for m in low_meds[:4]:
            m_name = (m.get("name") or "Medicine").strip()
            strength = (m.get("strength") or "").strip()
            label = f"{m_name} {strength}".strip()
            low_names.append(label)
            days_rem = m.get("days_remaining")
            if days_rem is not None:
                stock_phrases.append(f"{label} ({int(days_rem)} days left)")
            else:
                stock_phrases.append(f"{label} (low stock)")

        parts.append(
            "Restock alert! Running low on: "
            + ", ".join(stock_phrases)
            + ". दवाई रीस्टॉक अलर्ट: स्टॉक कम है। "
            "If you say, I'll message Vasundhra Medicos ordering the medicine. "
            "अगर आप कहें, तो मैं वसुंधरा मेडिकोस को दवाई ऑर्डर करने का मैसेज भेज दूँ?"
        )

    return (" ".join(parts), low_names)


def handle_local_intent(query: str, client: Optional[AiraApiClient] = None) -> str:
    """
    Empathetic, zero-latency local fallback engine.
    Executes real webapp actions (Dose Confirm, Doctor Details, SOS) even offline!
    """
    q = query.lower().strip()
    elder_name = client.get_preferred_name() if client else "दादाजी"

    # Action 1: Emergency SOS
    if any(k in q for k in ("help", "bachao", "emergency", "madad", "gir", "chhati", "chest", "heart", "मदद", "बचाओ", "इमरजेंसी", "दर्द", "चक्कर")):
        if client:
            client.trigger_sos(source="voice_local_intent")
        return f"घबराइए मत {elder_name}! मैंने तुरंत आपके परिवार और डॉक्टर को इमरजेंसी अलर्ट (SOS) भेज दिया है। आप आराम से बैठ जाइए और गहरी साँस लीजिए, मदद तुरंत पहुँच रही है।"

    # Action 2: Doctor inquiries & connect
    if any(k in q for k in ("doctor", "dr", "डॉक्टर", "वैद्य", "अस्पताल")):
        if client:
            doc = client.get_doctor_details()
            if doc:
                d_name = doc.get("full_name", "डॉ. वी. के. शर्मा")
                d_phone = doc.get("phone_e164", "")
                if any(w in q for w in ("call", "connect", "baat", "phone", "कॉल", "बात", "फोन")):
                    client.connect_doctor(channel="call")
                    return f"जी {elder_name}, मैंने आपके डॉक्टर {d_name} जी को कॉल अलर्ट भेज दिया है। वे आपसे शीघ्र ही संपर्क करेंगे।"
                return f"{elder_name}, आपके डॉक्टर {d_name} हैं और उनका नंबर {d_phone} है। क्या मैं उनसे बात करने के लिए कॉल लगाऊँ?"
        return f"{elder_name}, आपके डॉक्टर डॉ. वी. के. शर्मा हैं। अगर आप चाहें तो मैं तुरंत उन्हें फोन लगा सकती हूँ।"

    # Action 3: Medicine confirmation ("I took medicine" / "दवा ले ली")
    if any(k in q for k in ("le li", "kha li", "took", "taken", "done", "ले ली", "खा ली", "पी ली", "हो गई")):
        if client:
            due = client.get_due_or_upcoming_doses(window_minutes=90)
            if due:
                d_target = due[0]
                client.mark_dose_taken(d_target["id"])
                med_name = d_target.get("medicine_name", "दवा")
                return f"बहुत बढ़िया {elder_name}! मैंने ऐप में दर्ज़ कर दिया है कि आपने {med_name} ले ली है। शाबाश!"
        return f"बहुत अच्छा {elder_name}! मैंने दर्ज़ कर लिया है कि आपने अपनी दवा समय पर ले ली है।"

    # Action 4: Medicine schedule query ("What medicines do I have today?")
    if any(k in q for k in ("dawa", "dawai", "medicine", "tablet", "goli", "दवा", "दवाई", "गोली", "खुराक")):
        if client and client.doses_cache:
            pending = [d for d in client.doses_cache if d.get("status") == "scheduled"]
            if pending:
                items = [f"{d.get('medicine_name')} (समय {d.get('scheduled_time', '')[:5]})" for d in pending]
                return f"{elder_name}, आज आपकी बाकी दवाइयां हैं: {', '.join(items)}। कृपया इन्हें समय पर ज़रूर लीजिए।"
            else:
                return f"{elder_name}, बहुत ख़ुशी की बात है! आपकी आज की सभी निर्धारित दवाइयां पूरी हो चुकी हैं।"
        return "आपकी सुबह की ब्लड प्रेशर और दोपहर की दवा निर्धारित है। कृपया समय पर एक गिलास पानी के साथ लीजिए।"

    # Action 5: Clock & Date
    if any(k in q for k in ("time", "samay", "kitne baje", "टाइम", "समय", "कितने बजे")):
        return get_time_string_hindi()

    if any(k in q for k in ("date", "tarikh", "aaj kya", "din", "तारीख", "दिन", "आज क्या")):
        return get_date_string_hindi()

    # Action 6: Humor
    if any(k in q for k in ("joke", "chutkula", "hansao", "mazak", "चुटकुला", "हंसाओ", "मजाक")):
        return random.choice(HINDI_JOKES)

    # Action 7: Identity
    if any(k in q for k in ("who are you", "tum kaun ho", "aap kaun", "naam", "तुम कौन हो", "आप कौन", "नाम क्या")):
        return f"मैं आइरा हूँ, आपकी देखभाल और साथ देने वाली डिजिटल साथी। दवा याद दिलाने से लेकर डॉक्टर से जोड़ने तक, मैं हमेशा आपके साथ हूँ {elder_name}!"

    # Action 8: Greetings
    if any(k in q for k in ("kaise ho", "how are you", "theek ho", "कैसी हो", "कैसे हो", "क्या हाल")):
        return f"नमस्ते {elder_name}! मैं बिल्कुल ठीक हूँ। आप बताइए, आपकी सेहत कैसी है और आज आपका मन कैसा है?"

    if any(k in q for k in ("namaste", "hello", "hi", "pranam", "नमस्ते", "प्रणाम", "हेलो")):
        return f"नमस्ते {elder_name}! प्रणाम। कहिए, आज मैं आपकी क्या सेवा करूँ?"

    if any(k in q for k in ("thank you", "thanks", "shukriya", "dhanyawad", "धन्यवाद", "शुक्रिया")):
        return f"अरे {elder_name}, इसमें धन्यवाद की कोई बात नहीं! आपकी सेवा और साथ देना ही मेरा काम है।"

    return f"जी {elder_name}, मैंने सुना। मैं हर समय आपकी सहायता और देखभाल के लिए तैयार हूँ।"


def transcribe_wav_vosk(wav_path: str, model_path: str = DEFAULT_MODEL) -> str:
    """Offline speech transcription using Vosk as local fallback."""
    if not Model or not KaldiRecognizer or not os.path.exists(model_path) or not os.path.exists(wav_path):
        return ""
    try:
        model = Model(model_path)
        rec = KaldiRecognizer(model, 16000)
        with wave.open(wav_path, "rb") as wf:
            while True:
                data = wf.readframes(4000)
                if len(data) == 0:
                    break
                rec.AcceptWaveform(data)
        res = json.loads(rec.FinalResult())
        return res.get("text", "").strip()
    except Exception:
        return ""


# ============================================================================
# High-Fidelity Speech Recording (Push-to-Talk with Adaptive Noise Floor)
# ============================================================================

def _preprocess_boya_audio(
    raw_audio_16k: bytes,
    baseline_rms: float,
    max_agc_gain: float = 6.0,
) -> bytes:
    """
    Cleans & boosts Boya/USB lapel mic audio before sending to Gemini or Vosk:
      1. Removes USB DC offset.
      2. Applies gentle ~85Hz high-pass filter to strip 50/60Hz electrical hum & table thumps.
      3. Applies smart Auto-Gain Control (AGC) up to max_agc_gain when real speech is present,
         targeting -4 dBFS peak with soft limiting so quiet voices sound crisp without clipping.
    """
    if np is None or not raw_audio_16k:
        return raw_audio_16k

    samples = np.frombuffer(raw_audio_16k, dtype=np.int16).astype(np.float64)
    if len(samples) < 160:
        return raw_audio_16k

    # 1. Remove DC bias
    samples = samples - np.mean(samples)

    # 2. First-order high-pass filter (~85 Hz at 16 kHz -> alpha ≈ 0.967)
    alpha = 0.967
    hp = np.empty_like(samples)
    hp[0] = 0.0
    diffs = np.diff(samples, prepend=samples[0])
    for i in range(1, len(samples)):
        hp[i] = alpha * (hp[i - 1] + diffs[i])

    # 3. Auto-Gain Normalization (only boost if peak stands clearly above noise floor)
    peak_99 = float(np.percentile(np.abs(hp), 99))
    rms_all = float(np.sqrt(np.mean(hp ** 2)))
    if peak_99 > max(baseline_rms * 1.4, 180.0) and rms_all > 50.0:
        target_peak = 21000.0  # ~ -3.8 dBFS headroom
        gain = min(max_agc_gain, max(1.0, target_peak / max(peak_99, 1.0)))
        hp = hp * gain

    # Soft limiter near full scale to prevent harsh digital clipping
    hp = 31000.0 * np.tanh(hp / 31000.0)
    return np.clip(hp, -32767, 32767).astype(np.int16).tobytes()


def record_speech_push_to_talk(
    device: int | str | None,
    out_wav: str = DEFAULT_QUERY_WAV,
    max_duration: float = 16.0,
    silence_timeout: float = 1.45,
    auto_stop_on_speech: bool = True,
    mic_gain: float = 2.5,
    button_watcher: Any | None = None,
) -> bool:
    """
    High-sensitivity recorder tuned for Boya condenser/lapel microphones on USB sound cards:
      - Discards initial 0.10s USB ADC open pop before calibrating ambient noise.
      - Uses median RMS over 0.16s so transient clicks don't spike threshold.
      - Retains pre-roll audio so first syllables are never clipped.
      - Applies DC removal, 85Hz hum filtering, and smart Auto-Gain Control.
    """
    if sd is None:
        return False

    # Brief acoustic decay after TTS tail silence before opening mic
    time.sleep(0.08)

    dev_info = sd.query_devices(device, "input")
    hw_rate = int(dev_info.get("default_samplerate", 44100))

    candidates = [hw_rate, 48000, 44100, 16000]
    rec_rate = hw_rate
    for cand in candidates:
        try:
            sd.check_input_settings(device=device, channels=1, dtype="int16", samplerate=cand)
            rec_rate = cand
            break
        except Exception:
            continue

    q: queue.Queue[bytes] = queue.Queue()

    def callback(indata, frames, time_info, status):
        q.put(indata.tobytes() if isinstance(indata, np.ndarray) else bytes(indata))

    blocksize = int(rec_rate * 0.08)
    stream = sd.InputStream(
        samplerate=rec_rate,
        blocksize=blocksize,
        device=device,
        dtype="int16",
        channels=1,
        callback=callback,
    )

    # Flush lingering Enter keys and stop signals, and publish active recording state
    while check_manual_wake_trigger():
        pass
    consume_touch_stop()
    held_into_recording = bool(button_watcher and button_watcher.is_pressed())
    button_was_held_long = held_into_recording
    if button_watcher:
        button_watcher.consume_press()
        button_watcher.consume_release()
    set_recording_state(True)

    recorded_frames: list[bytes] = []
    speech_started = False
    speech_duration = 0.0
    last_sound_time = time.time()
    start_time = time.time()
    last_display_time = 0.0
    no_speech_patience = min(8.5, max_duration)
    baseline_noise_rms = 220.0

    print("\n🔴 RECORDING (High-Sensitivity Boya Mode)... Speak naturally in Hindi/English")
    print("   👉 Tip: Press [Enter], release/tap Push Button, or tap '⏹️ भेजें' anytime to get your answer.\n")

    stream.start()
    try:
        # Step 1a: Discard first 0.10s USB stream open transient
        flush_t = time.time()
        while time.time() - flush_t < 0.10:
            try:
                q.get(timeout=0.05)
            except queue.Empty:
                pass

        # Step 1b: 0.16s median ambient noise calibration (keep frames as pre-roll)
        ambient_samples = []
        init_t = time.time()
        while time.time() - init_t < 0.16:
            try:
                ch = q.get(timeout=0.06)
                recorded_frames.append(ch)
                ambient_samples.append(_compute_chunk_rms(ch))
            except queue.Empty:
                pass

        if ambient_samples:
            ambient_samples.sort()
            baseline_noise_rms = float(ambient_samples[len(ambient_samples) // 2])
        else:
            baseline_noise_rms = 220.0

        # Sensitive adaptive threshold scaled by mic_gain for soft/distant Boya pickup
        sensitivity_factor = max(1.35, 2.0 - (max(1.0, mic_gain) - 1.0) * 0.15)
        min_floor = max(160, int(340 / max(1.0, mic_gain * 0.65)))
        speech_thresh_rms = max(int(baseline_noise_rms * sensitivity_factor), min_floor)
        thresh_db = 20 * math.log10(max(1, speech_thresh_rms) / 32768.0)

        while time.time() - start_time < max_duration:
            now = time.time()
            if now - start_time > 0.35 and (check_manual_wake_trigger() or consume_touch_stop()):
                print("\n⏹️  [Enter/Touch pressed — Finished speaking, generating answer...]")
                break

            btn_currently_held = bool(button_watcher and button_watcher.is_pressed())
            if button_watcher:
                if btn_currently_held and button_watcher.press_duration() >= 0.45:
                    button_was_held_long = True
                if now - start_time > 0.35:
                    if button_was_held_long and (button_watcher.consume_release() or not btn_currently_held):
                        print("\n⏹️  [Push button released — Finished speaking, generating answer...]")
                        break
                    if not button_was_held_long and button_watcher.consume_press():
                        print("\n⏹️  [Push button pressed — Finished speaking, generating answer...]")
                        break

            # Don't hang full 16s if user stayed silent (unless physically holding push-to-talk button)
            if not btn_currently_held and not speech_started and (now - start_time) > no_speech_patience:
                print("\n⏹️  [No speech detected within listen window]")
                break

            try:
                chunk = q.get(timeout=0.08)
            except queue.Empty:
                continue

            recorded_frames.append(chunk)
            rms = _compute_chunk_rms(chunk)

            norm_db = 20 * math.log10(max(1, rms) / 32768.0)
            bars = max(0, min(8, int((norm_db + 52) / 5.0)))
            meter = "█" * bars + "░" * (8 - bars)

            if rms > speech_thresh_rms:
                if not speech_started:
                    speech_started = True
                    # Keep ~0.4s pre-roll frames right before first detected speech
                    preroll_chunks = max(5, len(recorded_frames) - 6)
                    if len(recorded_frames) > 8:
                        recorded_frames = recorded_frames[preroll_chunks:]
                speech_duration += 0.08
                last_sound_time = now

            if now - last_display_time > 0.10:
                last_display_time = now
                if speech_started:
                    sil_elapsed = now - last_sound_time
                    status = f"Listening... [Sil: {sil_elapsed:0.1f}s]"
                else:
                    status = f"Listening closely (Thresh: {thresh_db:0.0f}dB)..."
                set_live_status(f"REC [{meter} {norm_db:3.0f}dB] {status}")
                if sys.stdin and sys.stdin.isatty():
                    sys.stdout.write(f"\r🎤 [{meter} {norm_db:3.0f}dB] {status:<45}")
                    sys.stdout.flush()

            # End of speech: require at least 0.32s speech and silence_timeout pause
            # (wait patiently while physical push button is actively held down)
            if not btn_currently_held and auto_stop_on_speech and speech_started and speech_duration >= 0.32:
                if now - last_sound_time > silence_timeout:
                    print("\n⏹️  [Speech finished]")
                    break
    finally:
        set_recording_state(False)
        consume_touch_stop()
        if button_watcher:
            button_watcher.clear_events()
        stream.stop()
        stream.close()

    if not recorded_frames:
        return False

    raw_audio = b"".join(recorded_frames)

    # Resample to 16000 Hz mono PCM
    if rec_rate != 16000:
        if audioop:
            resampled_audio, _ = audioop.ratecv(raw_audio, 2, 1, rec_rate, 16000, None)
        else:
            samples = np.frombuffer(raw_audio, dtype=np.int16)
            out_len = int(len(samples) * 16000 / rec_rate)
            resampled_audio = np.interp(np.linspace(0, len(samples) - 1, out_len), np.arange(len(samples)), samples).astype(np.int16).tobytes()
    else:
        resampled_audio = raw_audio

    # Apply Boya DSP cleanup + Auto-Gain boost
    final_audio = _preprocess_boya_audio(resampled_audio, baseline_rms=baseline_noise_rms, max_agc_gain=6.0)

    with wave.open(out_wav, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(final_audio)

    return os.path.exists(out_wav) and os.path.getsize(out_wav) > 1500


# ============================================================================
# Conversational AI Companion Engine (Gemini 1.5/2.0 Flash + Webapp Context)
# ============================================================================

class AiraChatBot:
    """
    Conversational Companion Engine.
    Fixes the 'repeats what I already said' bug completely:
      1. Transcribes audio in an independent step (no past history interference).
      2. Strictly alternates turns in conversation history (user -> model).
      3. Injects live webapp state (elder name, doctor, medicines, timings).
    """

    def __init__(
        self,
        gemini_key: str | None = None,
        openai_key: str | None = None,
        api_client: Optional[AiraApiClient] = None,
        max_history_turns: int = 8,
    ) -> None:
        self.gemini_key = gemini_key or os.environ.get("GEMINI_API_KEY")
        self.openai_key = openai_key or os.environ.get("OPENAI_API_KEY")
        self.api_client = api_client
        self.max_history_turns = max_history_turns
        self._preferred_model: Optional[str] = None
        self.pending_restock_medicines: List[str] = []
        self._http_lock = threading.Lock()
        self._https_conn: Optional[http.client.HTTPSConnection] = None
        # History is strictly alternating: [{"role": "user", ...}, {"role": "model", ...}]
        self.history: list[dict] = []

    def _call_gemini(self, payload: dict, timeout: float = 10.0) -> Optional[str]:
        """Executes a low-latency Gemini generateContent call with persistent TLS + zero thinking delay."""
        if not self.gemini_key:
            return None
        models = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"]
        if self._preferred_model and self._preferred_model in models:
            models.remove(self._preferred_model)
            models.insert(0, self._preferred_model)

        headers = {"Content-Type": "application/json", "Connection": "keep-alive"}
        for mod in models:
            req_payload = dict(payload)
            gen_cfg = dict(payload.get("generationConfig", {}))
            if mod.startswith("gemini-2.5") and "thinkingConfig" not in gen_cfg:
                gen_cfg["thinkingConfig"] = {"thinkingBudget": 0}
            req_payload["generationConfig"] = gen_cfg
            body_bytes = json.dumps(req_payload).encode("utf-8")
            path = f"/v1beta/models/{mod}:generateContent?key={self.gemini_key}"

            # Try persistent HTTPS keep-alive connection first to skip TLS handshake latency
            with self._http_lock:
                for attempt in range(2):
                    try:
                        if self._https_conn is None:
                            self._https_conn = http.client.HTTPSConnection(
                                "generativelanguage.googleapis.com", timeout=timeout
                            )
                        self._https_conn.timeout = timeout
                        self._https_conn.request("POST", path, body=body_bytes, headers=headers)
                        resp = self._https_conn.getresponse()
                        raw = resp.read().decode("utf-8")
                        if 200 <= resp.status < 300:
                            data = json.loads(raw)
                            cands = data.get("candidates", [])
                            if cands:
                                parts = cands[0].get("content", {}).get("parts", [])
                                if parts:
                                    self._preferred_model = mod
                                    return parts[0].get("text", "").strip()
                        break
                    except Exception:
                        try:
                            if self._https_conn:
                                self._https_conn.close()
                        except Exception:
                            pass
                        self._https_conn = None
                        if attempt == 1:
                            break
        return None

    def reset_history(self) -> None:
        """Clears conversation context."""
        self.history.clear()

    def get_engine_name(self) -> str:
        if self.gemini_key:
            return "Google Gemini Multimodal AI (Cloud Free Tier)"
        if self.openai_key:
            return "OpenAI (Online)"
        return "Local Elder-Care Engine (Offline)"

    def build_system_instruction(self) -> str:
        """Constructs system instruction populated with real-time webapp data."""
        elder_name = self.api_client.get_preferred_name() if self.api_client else "दादाजी (Ramesh Sharma)"
        med_summary = self.api_client.format_medicines_summary() if self.api_client else "मेटफॉर्मिन 500 मिलीग्राम (सुबह और रात), एम्लोडिपिन 5 मिलीग्राम (सुबह)"
        doc = self.api_client.get_doctor_details() if self.api_client else None
        doc_str = f"{doc.get('full_name', 'डॉ. वी. के. शर्मा')} (फोन: {doc.get('phone_e164', '+919810012345')})" if doc else "डॉ. वी. के. शर्मा (+919810012345)"

        return (
            f"You are AIRA, a compassionate, warm, and highly capable AI voice companion (like Gemini Voice) caring for an elder in India.\n"
            f"Current Patient Information:\n"
            f"- Elder Name: {elder_name}\n"
            f"- Attending Doctor: {doc_str}\n"
            f"- Today's Scheduled Medicines & Timings:\n{med_summary}\n\n"
            "Core Directives:\n"
            f"1. Address the elder with deep affection and respect as '{elder_name}' or 'आप'.\n"
            "2. Direct & Concise Answer: Answer exactly what they asked in 1 to 2 spoken sentences! Never give generic canned responses.\n"
            "3. Multilingual: Naturally match their language — pure Hindi, Indian English, or mixed Hinglish. If they ask in Hindi, reply in polite Hindi.\n"
            "4. Medicine Confirmation: If the user says they took their medicine ('हाँ ले ली', 'medicine taken', 'done'), praise them warmly and confirm it is recorded.\n"
            "5. Doctor Connect: If they ask about their doctor or want to talk to doctor, provide their doctor's name and confirm an alert or call can be made.\n"
            "6. Safety & SOS: If chest pain, severe dizziness, falling, or emergency is mentioned, immediately reassure them and confirm emergency SOS alert is sent.\n"
            "7. Plain Spoken Output: NEVER output markdown asterisks (**bold**), bullet points, hashtags, or emojis. Output only plain natural spoken text."
        )

    def transcribe_audio_gemini(self, wav_path: str) -> str:
        """
        Step 1: Transcribes voice audio using Gemini with ZERO past history.
        This completely prevents hallucinating or repeating previous turns.
        """
        if not self.gemini_key or not os.path.exists(wav_path) or os.path.getsize(wav_path) < 1000:
            return ""

        with open(wav_path, "rb") as f:
            audio_b64 = base64.b64encode(f.read()).decode("utf-8")

        prompt = (
            "Listen very carefully to this audio clip recorded on a quiet Boya lapel/tabletop microphone. "
            "The speaker is an Indian elder speaking in Hindi, Indian English, or mixed Hinglish (even softly).\n"
            "Task: Transcribe exactly what the speaker said verbatim.\n"
            "Rules:\n"
            "- Even if the voice is soft or slightly distant, transcribe every recognizable Hindi/English word accurately.\n"
            "- Return ONLY the transcription text.\n"
            "- Only if the clip is completely silent, pure static, or has zero speech, return exactly: [UNCLEAR]."
        )

        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"inlineData": {"mimeType": "audio/wav", "data": audio_b64}},
                        {"text": prompt},
                    ],
                }
            ],
            "generationConfig": {"temperature": 0.1, "maxOutputTokens": 120},
        }

        res = self._call_gemini(payload, timeout=10.0)
        if not res or "[unclear]" in res.lower():
            return ""
        return res

    def _handle_action_intent(self, q_clean: str) -> Optional[str]:
        """Executes deterministic webapp/safety actions (SOS, Dose Taken, Language, Reset) when matched."""
        elder_name = self.api_client.get_preferred_name() if self.api_client else "दादाजी"
        q_low = q_clean.lower()

        # Check for SOS intent
        if any(w in q_low for w in ("help", "bachao", "emergency", "madad", "gir", "मदद", "बचाओ", "इमरजेंसी", "चक्कर", "गिर गया")):
            if self.api_client:
                self.api_client.trigger_sos(source="device")
            sos_reply = f"घबराइए मत {elder_name}! मैंने तुरंत आपके परिवार और डॉक्टर को इमरजेंसी अलर्ट (SOS) भेज दिया है। आप आराम से बैठ जाइए, सहायता रास्ते में है।"
            self._append_history_turn(q_clean, sos_reply)
            return sos_reply

        # Check for Dose confirmation intent ("हाँ ले ली" / "मैंने दवा खा ली")
        if any(w in q_low for w in ("le li", "kha li", "took", "taken", "ले ली", "खा ली", "दवा ले ली")):
            if self.api_client:
                due = self.api_client.get_due_or_upcoming_doses(window_minutes=90)
                if due:
                    target_dose = due[0]
                    self.api_client.mark_dose_taken(target_dose["id"])
                    med_name = target_dose.get("medicine_name", "दवा")
                    confirm_reply = f"बहुत बढ़िया {elder_name}! मैंने ऐप में दर्ज़ कर दिया है कि आपने {med_name} ले ली है। अपना ख्याल रखिएगा!"
                    self._append_history_turn(q_clean, confirm_reply)
                    return confirm_reply

        # Check for profile update intent (Language change from voice)
        if any(w in q_low for w in ("अंग्रेजी में बात", "speak in english", "talk in english")):
            if self.api_client:
                self.api_client.update_preferences(language="en")
            lang_reply = f"Sure {elder_name}! I have set your preferred language to English in the app."
            self._append_history_turn(q_clean, lang_reply)
            return lang_reply

        if any(w in q_low for w in ("हिंदी में बात", "speak in hindi", "talk in hindi")):
            if self.api_client:
                self.api_client.update_preferences(language="hi")
            lang_reply = f"जी {elder_name}, मैंने ऐप में आपकी पसंदीदा भाषा हिंदी सेट कर दी है।"
            self._append_history_turn(q_clean, lang_reply)
            return lang_reply

        # Check for Vasundhra Medicos restock order confirmation or request
        explicit_order = any(
            w in q_low
            for w in (
                "vasundhra",
                "medicos",
                "order medicine",
                "order the medicine",
                "restock",
                "refill",
                "दवाई ऑर्डर",
                "दवा ऑर्डर",
                "वसुंधरा",
                "मैसेज भेज",
            )
        )
        confirm_pending = bool(self.pending_restock_medicines) and any(
            w in q_low
            for w in ("yes", "yeah", "sure", "ok", "okay", "do it", "send", "haan", "han", "हाँ", "हां", "जी", "भेज दो", "कर दो")
        )
        if explicit_order or confirm_pending:
            meds_to_order = list(self.pending_restock_medicines)
            self.pending_restock_medicines = []
            if self.api_client:
                res = self.api_client.request_pharmacy_restock("Vasundhra Medicos", meds_to_order or None)
                if res and res.get("medicines"):
                    meds_to_order = list(res.get("medicines") or [])
            meds_str = ", ".join(meds_to_order) if meds_to_order else "your low-stock medicines"
            order_reply = (
                f"Done {elder_name}! I have queued the restock order message to Vasundhra Medicos for {meds_str} "
                f"and updated the alert on the app. वसुंधरा मेडिकोस को ऑर्डर मैसेज भेज दिया गया है।"
            )
            self._append_history_turn(q_clean, order_reply)
            return order_reply

        # Reset history command
        if any(w in q_low for w in ("नया विषय", "reset chat", "clear memory", "forget all", "start over")):
            self.reset_history()
            return f"जी {elder_name}, मैंने पिछली बातें हटा दी हैं। बताइए, अब क्या बात करनी है?"

        return None

    def _append_history_turn(self, user_text: str, model_reply: str) -> None:
        self.history.append({"role": "user", "parts": [{"text": user_text}]})
        self.history.append({"role": "model", "parts": [{"text": model_reply}]})
        if len(self.history) > self.max_history_turns * 2:
            self.history = self.history[-self.max_history_turns * 2 :]

    def _reply_audio_single_call(self, wav_path: str) -> Optional[Tuple[str, str]]:
        """
        Fast single-roundtrip multimodal audio understanding + response.
        Eliminates a second sequential HTTP call to Gemini (saves ~1.5-3.5s per turn).
        """
        if not self.gemini_key or not os.path.exists(wav_path) or os.path.getsize(wav_path) < 1000:
            return None

        with open(wav_path, "rb") as f:
            audio_b64 = base64.b64encode(f.read()).decode("utf-8")

        prompt = (
            "Listen carefully to this Boya mic clip of an Indian elder speaking Hindi, English, or Hinglish. "
            'Return ONLY valid JSON with two string fields: {"transcript": "...", "reply": "..."}. '
            'If completely silent or unintelligible static, set "transcript" to "[UNCLEAR]" and "reply" to "". '
            'Otherwise put the exact verbatim words in "transcript" and a warm, concise 1-2 sentence spoken reply in "reply".'
        )
        contents = list(self.history)
        contents.append(
            {
                "role": "user",
                "parts": [
                    {"inlineData": {"mimeType": "audio/wav", "data": audio_b64}},
                    {"text": prompt},
                ],
            }
        )
        payload = {
            "systemInstruction": {"parts": [{"text": self.build_system_instruction()}]},
            "contents": contents,
            "generationConfig": {
                "temperature": 0.4,
                "maxOutputTokens": 240,
                "responseMimeType": "application/json",
            },
        }
        raw = self._call_gemini(payload, timeout=10.0)
        if not raw:
            return None

        cleaned_raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE)
        try:
            parsed = json.loads(cleaned_raw)
        except Exception:
            return None
        if not isinstance(parsed, dict):
            return None

        transcript = str(parsed.get("transcript", "")).strip()
        if not transcript or "[unclear]" in transcript.lower():
            return ("", "")

        action_reply = self._handle_action_intent(transcript)
        if action_reply:
            return (transcript, clean_text_for_tts(action_reply))

        reply_text = clean_text_for_tts(str(parsed.get("reply", "")).strip())
        if not reply_text:
            return None

        self._append_history_turn(transcript, reply_text)
        return (transcript, reply_text)

    def reply_audio(self, wav_path: str) -> Tuple[str, str]:
        """
        Processes voice query with minimal latency:
          1. Single-call Gemini multimodal transcription + response (zero extra roundtrip).
          2. Falls back to Vosk + 2-step transcribe/reply if needed.
        """
        # If no cloud Gemini key, use local Vosk
        if not self.gemini_key:
            vosk_text = transcribe_wav_vosk(wav_path)
            if vosk_text:
                reply = handle_local_intent(vosk_text, self.api_client)
                return vosk_text, clean_text_for_tts(reply)
            return "(Unclear audio)", "माफ़ कीजिए, मुझे आपकी आवाज़ साफ़ सुनाई नहीं दी। क्या आप कृपया थोड़ा नज़दीक आकर दोबारा बोल सकते हैं?"

        # Fast path: 1-call multimodal audio -> transcript + reply
        fast = self._reply_audio_single_call(wav_path)
        if fast is not None:
            fast_tx, fast_reply = fast
            if fast_tx and fast_reply:
                return fast_tx, fast_reply
            # Unclear from single call -> try local Vosk fallback before giving up
            vosk_text = transcribe_wav_vosk(wav_path)
            if vosk_text:
                return vosk_text, self.reply_text(vosk_text)
            return "(Unclear audio)", "माफ़ कीजिए, मुझे आपकी आवाज़ साफ़ सुनाई नहीं दी। क्या आप कृपया दोबारा बोल सकते हैं?"

        # Fallback 2-step flow if single-call JSON failed
        user_transcript = self.transcribe_audio_gemini(wav_path) or transcribe_wav_vosk(wav_path)
        if not user_transcript:
            notify_reply = "माफ़ कीजिए, मुझे आपकी आवाज़ साफ़ सुनाई नहीं दी। क्या आप कृपया दोबारा बोल सकते हैं?"
            return "(Unclear audio)", notify_reply

        reply = self.reply_text(user_transcript)
        return user_transcript, reply

    def reply_text(self, user_query: str) -> str:
        """
        Generates conversational response using clean alternating history
        and executes real webapp commands (Dose Taken, Doctor Connect, SOS).
        """
        q_clean = user_query.strip()
        if not q_clean:
            return "जी, कहिए? मैं सुन रही हूँ।"

        action_reply = self._handle_action_intent(q_clean)
        if action_reply:
            return action_reply

        if self.gemini_key:
            # Enforce clean alternating user -> model turns
            contents = list(self.history)
            contents.append({"role": "user", "parts": [{"text": q_clean}]})

            payload = {
                "systemInstruction": {"parts": [{"text": self.build_system_instruction()}]},
                "contents": contents,
                "generationConfig": {"temperature": 0.6, "maxOutputTokens": 180},
            }
            raw_reply = self._call_gemini(payload, timeout=10.0)
            if raw_reply:
                clean_reply = clean_text_for_tts(raw_reply)
                self._append_history_turn(q_clean, clean_reply)
                return clean_reply

        # Offline fallback
        local_reply = handle_local_intent(q_clean, self.api_client)
        clean_local = clean_text_for_tts(local_reply)
        self._append_history_turn(q_clean, clean_local)
        return clean_local


# ============================================================================
# Scheduled Medicine Alarm & Confirmation Daemon (3-in-1 Combined System)
# ============================================================================

class MedicineAlarmDaemon:
    """
    Background daemon for scheduled medicine alarms:
      1. Plays chime & announces reminder over Mivi Play speaker.
      2. Opens mic for 7 seconds to auto-listen for voice confirmation ("हाँ ले ली").
      3. Automatically marks dose TAKEN in the webapp (instant green checkmark!).
      4. Re-prompts gently every 5 minutes if unconfirmed.
    """

    def __init__(
        self,
        api_client: AiraApiClient,
        bot: AiraChatBot,
        input_dev: int | str | None,
        voice: str = DEFAULT_VOICE,
        sink: str | None = None,
        mic_gain: float = DEFAULT_MIC_GAIN,
        button_watcher: Any | None = None,
    ) -> None:
        self.api_client = api_client
        self.bot = bot
        self.input_dev = input_dev
        self.voice = voice
        self.sink = sink
        self.mic_gain = mic_gain
        self.button_watcher = button_watcher
        self.running = False
        self.last_reminded: Dict[str, float] = {}  # dose_id -> timestamp
        self.thread: Optional[threading.Thread] = None
        self._wake_event = threading.Event()
        self._last_announced_sos_id: Optional[str] = None

    def start(self) -> None:
        self.running = True
        self.api_client.start_live_stream(on_event=self._on_live_sync_event)
        self.thread = threading.Thread(target=self._run_loop, daemon=True)
        self.thread.start()

    def stop(self) -> None:
        self.running = False
        self._wake_event.set()
        self.api_client.stop_live_stream()

    def _on_live_sync_event(self, evt: Dict[str, Any]) -> None:
        """Called immediately when FastAPI SSE pushes any change from web or another device."""
        evt_type = evt.get("type")
        if evt_type == "sos_updated" and evt.get("status") == "active":
            src = evt.get("source", "")
            sos_id = str(evt.get("version") or evt.get("timestamp") or "")
            if src != "device" and sos_id != self._last_announced_sos_id:
                self._last_announced_sos_id = sos_id
                elder_name = self.api_client.get_preferred_name()
                msg = f"सावधान {elder_name}! वेब ऐप पर आपातकाल अलर्ट (SOS) सक्रिय हुआ है।"
                print(f"\n🚨 [Live SSE SOS]: {msg}")
                threading.Thread(
                    target=lambda: speak_aira(msg, voice=self.voice, sink=self.sink),
                    daemon=True,
                ).start()
        self._wake_event.set()

    def _run_loop(self) -> None:
        loop_count = 0
        while self.running:
            try:
                loop_count += 1
                # Hard real-time sync: SSE pushes instant updates, fallback refreshes doses+SOS every 4s and full sync every 16s
                if loop_count % 4 == 0:
                    self.api_client.sync_all()
                else:
                    self.api_client.fetch_doses()
                    self.api_client.fetch_active_sos()
                    if loop_count % 3 == 0:
                        self.api_client.send_heartbeat()

                now = datetime.datetime.now()
                now_ts = now.timestamp()
                elder_name = self.api_client.get_preferred_name()

                # Check today's doses
                for dose in list(self.api_client.doses_cache):
                    if dose.get("status") != "scheduled":
                        continue

                    dose_id = dose.get("id")
                    sched_time_str = dose.get("scheduled_time", "")
                    if not sched_time_str or not dose_id:
                        continue

                    # Parse HH:MM
                    try:
                        parts = sched_time_str.split(":")
                        dose_hour, dose_min = int(parts[0]), int(parts[1])
                    except Exception:
                        continue

                    # Check if dose is scheduled for right now (or within 30 mins)
                    is_current_minute = (now.hour == dose_hour and now.minute == dose_min)
                    is_recently_due = (0 <= (now.hour * 60 + now.minute) - (dose_hour * 60 + dose_min) <= 45)

                    last_remind_time = self.last_reminded.get(dose_id, 0.0)
                    time_since_last_remind = now_ts - last_remind_time

                    # Trigger initial alarm or 5-minute repeated re-prompt
                    should_remind = False
                    is_rep_rompt = False

                    if is_current_minute and (last_remind_time == 0.0):
                        should_remind = True
                    elif is_recently_due and last_remind_time > 0.0 and time_since_last_remind >= 300:  # 5 minutes
                        should_remind = True
                        is_rep_rompt = True
                    elif is_recently_due and last_remind_time == 0.0:
                        should_remind = True

                    if should_remind:
                        self._trigger_medicine_alarm(dose, elder_name, is_rep_rompt)
                        self.last_reminded[dose_id] = now_ts

            except Exception as e:
                print(f"⚠️ [Alarm Daemon Note]: {e}", file=sys.stderr)

            self._wake_event.wait(timeout=4.0)
            self._wake_event.clear()

    def _trigger_medicine_alarm(self, dose: Dict[str, Any], elder_name: str, is_reprompt: bool) -> None:
        """Executes the 3-in-1 alarm & confirmation interaction under exclusive mic lock."""
        med_name = dose.get("medicine_name", "दवा")
        strength = dose.get("strength", "")
        time_display = dose.get("scheduled_time", "")[:5]
        instr = dose.get("instructions", "")
        dose_id = dose.get("id")

        print("\n" + "=" * 62)
        print(f"⏰ MEDICINE ALARM TRIGGERED: {med_name} {strength} ({time_display})")
        print(f"   Patient: {elder_name} | Instructions: {instr or 'None'}")
        print("=" * 62)

        _alarm_mic_requested.set()
        try:
            with _mic_lock:
                # 1. Play gentle audio chime
                generate_and_play_alarm_chime(sink=self.sink)

                # 2. Voice announcement over Mivi Play
                if is_reprompt:
                    reminder_text = (
                        f"नमस्ते {elder_name}, एक ज़रूरी याददिहानी: क्या आपने अपनी {time_display} बजे की दवा '{med_name}' ले ली है? "
                        "कृपया समय पर दवा ज़रूर ले लीजिए।"
                    )
                else:
                    instr_phrase = f" इसे {instr}।" if instr else ""
                    reminder_text = (
                        f"नमस्ते {elder_name}! आपकी {time_display} बजे की दवा '{med_name} {strength}' का समय हो गया है।{instr_phrase} "
                        "क्या आपने दवा ले ली है?"
                    )

                print(f"\n🗣️  AIRA Reminder: \"{reminder_text}\"")
                speak_aira(reminder_text, voice=self.voice, sink=self.sink)

                # 3. Automatically open mic for 7 seconds to hear confirmation
                print("\n👂 Listening for your confirmation ('हाँ ले ली' / 'Yes')... (Speak now)")
                confirmed = False
                tmp_confirm_wav = (
                    "/tmp/aira_confirm.wav"
                    if sys.platform != "win32"
                    else os.path.join(os.environ.get("TEMP", "."), "aira_confirm.wav")
                )
                rec_ok = record_speech_push_to_talk(
                    self.input_dev,
                    out_wav=tmp_confirm_wav,
                    max_duration=7.0,
                    silence_timeout=1.8,
                    mic_gain=self.mic_gain,
                    button_watcher=self.button_watcher,
                )

                if rec_ok:
                    transcript, _ = self.bot.reply_audio(tmp_confirm_wav)
                    print(f"👤 You said: \"{transcript}\"")
                    t_low = transcript.lower()
                    if any(w in t_low for w in ("le li", "kha li", "yes", "took", "taken", "done", "हाँ", "ले ली", "खा ली", "पी ली", "हो गई", "yes i took")):
                        confirmed = True

                if confirmed:
                    self.api_client.mark_dose_taken(dose_id)
                    ack_text = f"बहुत बढ़िया {elder_name}! मैंने ऐप में दर्ज़ कर दिया है कि आपने {med_name} ले ली है। अपना ख्याल रखिएगा!"
                    print(f"\n🌸 AIRA: \"{ack_text}\"\n")
                    speak_aira(ack_text, voice=self.voice, sink=self.sink)
                else:
                    print("\nℹ️  Dose not confirmed yet. Will re-prompt in 5 minutes, or say 'Hey Aira' / press [Enter] anytime.\n")
        finally:
            _alarm_mic_requested.clear()


# ============================================================================
# Clean 16kHz Mic Stream + Hybrid Wake-Word / Push-to-Talk Wait Loop
# ============================================================================

def _apply_pcm_gain(pcm_bytes: bytes, gain: float = 1.0) -> bytes:
    """Applies DC bias removal and clean software preamp boost to 16kHz int16 mono PCM."""
    if not pcm_bytes or np is None or abs(gain - 1.0) < 0.05:
        return pcm_bytes
    arr = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32)
    if len(arr) == 0:
        return pcm_bytes
    arr = (arr - float(np.mean(arr))) * gain
    return np.clip(arr, -32767.0, 32767.0).astype(np.int16).tobytes()


def create_clean_mic_stream(device: int | str | None, audio_q: queue.Queue[bytes], gain: float = DEFAULT_MIC_GAIN):
    """
    Creates a clean 16kHz mono int16 input stream for Vosk wake-word detection.
    Auto-detects USB soundcard sample rate, resamples cleanly without clicks,
    and applies software preamp gain tuned for Boya lapel/tabletop mics.
    """
    dev_info = sd.query_devices(device, "input")
    hw_rate = int(dev_info.get("default_samplerate", 44100))

    candidates = list(dict.fromkeys([hw_rate, 48000, 44100, 16000]))
    supported_rate = hw_rate
    for cand in candidates:
        try:
            sd.check_input_settings(device=device, channels=1, dtype="int16", samplerate=cand)
            supported_rate = cand
            break
        except Exception:
            continue

    if supported_rate == 16000:
        try:
            def raw_cb(indata, frames, time_info, status):
                audio_q.put(_apply_pcm_gain(bytes(indata), gain))

            stream = sd.RawInputStream(
                samplerate=16000,
                blocksize=4000,
                device=device,
                dtype="int16",
                channels=1,
                callback=raw_cb,
            )
            return stream, f"16000 Hz (Native ALSA, {gain:.1f}x Boya Gain)"
        except Exception:
            pass

    if supported_rate == 48000:
        try:
            def cb_48k(indata, frames, time_info, status):
                mono = indata[:, 0] if indata.ndim > 1 else indata
                dec = (mono[0::3].astype(np.int32) + mono[1::3].astype(np.int32) + mono[2::3].astype(np.int32)) // 3
                audio_q.put(_apply_pcm_gain(dec.astype(np.int16).tobytes(), gain))

            stream = sd.InputStream(
                samplerate=48000,
                blocksize=4800,
                device=device,
                dtype="int16",
                channels=1,
                callback=cb_48k,
            )
            return stream, f"48000 Hz (3:1 Decimation to 16kHz, {gain:.1f}x Boya Gain)"
        except Exception:
            pass

    if audioop is not None:
        state = None

        def cb_audioop(indata, frames, time_info, status):
            nonlocal state
            raw_bytes = indata.tobytes() if isinstance(indata, np.ndarray) else bytes(indata)
            resampled, state = audioop.ratecv(raw_bytes, 2, 1, supported_rate, 16000, state)
            audio_q.put(_apply_pcm_gain(resampled, gain))

        stream = sd.InputStream(
            samplerate=supported_rate,
            blocksize=int(supported_rate * 0.1),
            device=device,
            dtype="int16",
            channels=1,
            callback=cb_audioop,
        )
        return stream, f"{supported_rate} Hz (Continuous C-Resample to 16kHz, {gain:.1f}x Boya Gain)"

    phase_acc = 0.0
    step = supported_rate / 16000.0

    def cb_phase(indata, frames, time_info, status):
        nonlocal phase_acc
        mono = indata[:, 0] if indata.ndim > 1 else indata
        in_len = len(mono)
        indices = []
        curr = phase_acc
        while curr < in_len:
            indices.append(curr)
            curr += step
        phase_acc = curr - in_len
        if indices:
            resampled = np.interp(np.array(indices), np.arange(in_len), mono)
            audio_q.put(_apply_pcm_gain(resampled.astype(np.int16).tobytes(), gain))

    stream = sd.InputStream(
        samplerate=supported_rate,
        blocksize=int(supported_rate * 0.1),
        device=device,
        dtype="int16",
        channels=1,
        callback=cb_phase,
    )
    return stream, f"{supported_rate} Hz (Phase-Preserving to 16kHz, {gain:.1f}x Boya Gain)"


def _compute_chunk_rms(data: bytes) -> int:
    if audioop is not None:
        return audioop.rms(data, 2)
    samples = np.frombuffer(data, dtype=np.int16).astype(float)
    return int(np.sqrt(np.mean(samples**2))) if len(samples) > 0 else 0


def _wait_for_interaction(
    input_dev: int | str | None,
    vosk_model: Any | None,
    has_tty: bool,
    mic_gain: float = DEFAULT_MIC_GAIN,
    button_watcher: Any | None = None,
) -> Tuple[str, str]:
    """
    Waits simultaneously for:
      1. Hands-free Vosk wake word ('Hey Aira' / 'नमस्ते' / 'सुनो') when vosk_model is loaded
      2. Physical 2-wire Push Button switch (GPIO -> GND)
      3. Touchscreen button signal (/tmp/aira_touch_wake) from aira_screen.py
      4. [Enter] or typed question when an interactive terminal is attached
    Yields the microphone immediately whenever MedicineAlarmDaemon requests it.
    """
    while True:
        # Let medicine alarm daemon use mic exclusively if active
        if _alarm_mic_requested.is_set():
            time.sleep(0.25)
            continue

        if vosk_model is None or KaldiRecognizer is None:
            # No Vosk model: poll non-blockingly for push button, touchscreen wake & optional TTY input
            if button_watcher and button_watcher.consume_press():
                print("\n🎯 [Push Button Triggered]")
                return ("voice_wake", "Push button")
            if consume_touch_wake():
                return ("voice_wake", "Touchscreen button")
            term = poll_terminal_trigger()
            if term is not None:
                if term.lower() in ("exit", "quit", "q"):
                    return ("exit", "")
                return ("text", term) if term else ("voice_wake", "Enter key")
            time.sleep(0.06)
            continue

        audio_q: queue.Queue[bytes] = queue.Queue()
        with _mic_lock:
            if _alarm_mic_requested.is_set():
                continue

            recognizer = KaldiRecognizer(vosk_model, TARGET_RATE)
            stream, _ = create_clean_mic_stream(input_dev, audio_q, gain=mic_gain)
            btn_hint = " / Push Button" if (button_watcher and button_watcher.enabled) else ""
            if has_tty:
                print(f"\n👂 Listening for 'Hey Aira' (or press [ENTER]{btn_hint} / tap '🎤 बोलें')...")
            else:
                print(f"\n👂 [Auto-Boot] Listening hands-free for 'Hey Aira' / 'नमस्ते' (or [ENTER]{btn_hint} / tap '🎤 बोलें')...")

            stream.start()
            try:
                last_display = 0.0
                last_heard = ""
                while True:
                    if _alarm_mic_requested.is_set():
                        # Yield mic cleanly for MedicineAlarmDaemon
                        break

                    if button_watcher and button_watcher.consume_press():
                        print("\n🎯 [Push Button Wake Triggered]")
                        return ("voice_wake", "Push button")

                    if consume_touch_wake():
                        print("\n🎯 [Touchscreen Wake Triggered]")
                        return ("voice_wake", "Touchscreen button")

                    term = poll_terminal_trigger()
                    if term is not None:
                        if term.lower() in ("exit", "quit", "q"):
                            return ("exit", "")
                        if term:
                            print()
                            return ("text", term)
                        print("\n🎯 [Manual Wake via Enter key]")
                        return ("voice_wake", "Enter key")

                    try:
                        data = audio_q.get(timeout=0.08)
                    except queue.Empty:
                        continue

                    rms = _compute_chunk_rms(data)
                    norm_db = 20 * math.log10(max(1, rms) / 32768.0)
                    bars = max(0, min(8, int((norm_db + 50) / 5.0)))
                    meter = "█" * bars + "░" * (8 - bars)

                    if recognizer.AcceptWaveform(data):
                        res = json.loads(recognizer.Result())
                        heard_text = res.get("text", "").strip()
                        if heard_text:
                            last_heard = heard_text
                            if heard_wake_word(heard_text):
                                print(f"\n🎯 [Wake Word Detected]: '{heard_text}'")
                                return ("voice_wake", f"Wake word '{heard_text}'")
                    else:
                        partial = json.loads(recognizer.PartialResult()).get("partial", "").strip()
                        if partial:
                            last_heard = partial
                            if heard_wake_word(partial):
                                print(f"\n🎯 [Wake Word Detected]: '{partial}'")
                                return ("voice_wake", f"Wake word '{partial}'")

                    now = time.time()
                    if now - last_display > 0.14:
                        last_display = now
                        disp = f"Hearing: '{last_heard}'" if last_heard else "Say 'Hey Aira' / [Enter] / Button"
                        set_live_status(f"[{meter} {norm_db:3.0f}dB] {disp}")
                        if has_tty:
                            short_disp = disp[:35] + "..." if len(disp) > 38 else disp
                            sys.stdout.write(f"\r👂 [{meter} {norm_db:3.0f}dB] {short_disp:<40}")
                            sys.stdout.flush()
            finally:
                try:
                    stream.stop()
                    stream.close()
                except Exception:
                    pass


# ============================================================================
# Main Interaction Loop (Hybrid Wake-Word + Push-to-Talk / Full Webapp Sync)
# ============================================================================

def run_chat_loop(
    device_hint: str | int | None = None,
    sink: str | None = None,
    model_path: str = DEFAULT_MODEL,
    voice: str = DEFAULT_VOICE,
    gemini_key: str | None = None,
    openai_key: str | None = None,
    api_url: str | None = None,
    access_code: str | None = None,
    pin: str | None = None,
    wake_word: bool = True,
    wait_network: bool = False,
    wait_timeout: int = 90,
    mic_gain: float = DEFAULT_MIC_GAIN,
    button_gpio: str | int | None = None,
    sos_gpio: str | int | None = None,
) -> None:
    """Full-scale AIRA Companion synced with FastAPI Webapp (auto-boot & hybrid wake ready)."""
    _install_console_tee()
    if sd is None or np is None:
        print("Required packages: sounddevice, numpy. Run: pip install sounddevice numpy", file=sys.stderr)
        return

    has_tty = bool(sys.stdin and sys.stdin.isatty())

    # Step 0: Wait for Wi-Fi / Internet & wake Render backend on boot if requested
    target_api = api_url or os.environ.get("AIRA_API_URL") or DEFAULT_API_URL
    if wait_network:
        wait_for_internet_and_backend(target_api, max_wait_sec=wait_timeout)

    # Ensure Mivi Play Bluetooth speaker & USB mic ALSA volume are ready + keep BT alive 24/7
    if auto_connect_speaker and not sink:
        try:
            detected_sink = auto_connect_speaker()
            if detected_sink:
                sink = detected_sink
        except Exception:
            pass
    if start_speaker_keepalive:
        start_speaker_keepalive(should_skip_fn=lambda: _audio_lock.locked() or _mic_lock.locked())
    ensure_alsa_mic_volume()

    input_dev = find_usb_input_device(device_hint)
    dev_info = sd.query_devices(input_dev, "input")
    dev_name = dev_info.get("name", "Default")

    # Step 1: Connect & Sync with Webapp API
    client = get_api_client(base_url=target_api, access_code=access_code, pin=pin)
    print("\n⏳ Connecting to AIRA Webapp Backend...")
    synced = client.sync_all()

    elder_name = client.get_preferred_name()
    doc_info = client.get_doctor_details()
    doc_str = f"{doc_info.get('full_name')} ({doc_info.get('phone_e164')})" if doc_info else "None"
    med_count = len(client.doses_cache)

    bot = AiraChatBot(gemini_key=gemini_key, openai_key=openai_key, api_client=client)

    # Load Vosk model for hands-free 'Hey Aira' wake word if requested & installed
    vosk_model = None
    if wake_word and Model is not None and KaldiRecognizer is not None and model_path and os.path.isdir(model_path):
        try:
            print(f"⏳ Loading Vosk wake-word model from {model_path}...")
            vosk_model = Model(model_path)
        except Exception as e:
            print(f"⚠️ Could not load Vosk model ({e}); falling back to Enter/Touchscreen/Button trigger.")

    # Initialize optional 2-wire GPIO Push Button switches:
    #   Talk Switch -> BCM GPIO 26 (Pin 37) + GND (Pin 39)
    #   SOS Switch  -> BCM GPIO 5  (Pin 29) + GND (Pin 30)
    resolved_btn_gpio = parse_button_gpio(
        button_gpio if button_gpio is not None else os.environ.get("AIRA_BUTTON_GPIO", str(DEFAULT_BUTTON_GPIO)),
        default=DEFAULT_BUTTON_GPIO,
    )
    button_watcher = PushButtonWatcher(gpio_pin=resolved_btn_gpio) if PushButtonWatcher else None
    button_ok = button_watcher.start() if button_watcher else False
    btn_summary = (
        f"Active on GPIO {resolved_btn_gpio} (Pin {gpio_to_physical_pin(resolved_btn_gpio) or '?'}) [{button_watcher.backend}]"
        if (button_watcher and button_ok)
        else (button_watcher.backend if button_watcher else "disabled")
    )

    resolved_sos_gpio = parse_button_gpio(
        sos_gpio if sos_gpio is not None else os.environ.get("AIRA_SOS_GPIO", str(DEFAULT_SOS_GPIO)),
        default=DEFAULT_SOS_GPIO,
    )
    if resolved_sos_gpio is not None and resolved_sos_gpio == resolved_btn_gpio:
        resolved_sos_gpio = None
    sos_watcher = PushButtonWatcher(gpio_pin=resolved_sos_gpio, debounce_sec=0.07) if PushButtonWatcher else None
    sos_ok = sos_watcher.start() if sos_watcher else False
    sos_summary = (
        f"Active on GPIO {resolved_sos_gpio} (Pin {gpio_to_physical_pin(resolved_sos_gpio) or '?'}) [{sos_watcher.backend}]"
        if (sos_watcher and sos_ok)
        else (sos_watcher.backend if sos_watcher else "disabled")
    )

    if vosk_model is not None:
        interaction_desc = "Hands-free 'Hey Aira' + [ENTER] Key + Push/SOS Buttons + 3.5\" Touch"
    elif has_tty:
        interaction_desc = "Push-to-Talk [ENTER] Key + Push/SOS Buttons + 3.5\" Touch"
    else:
        interaction_desc = "Push/SOS Buttons + [ENTER] on Screen + 3.5\" Touch (No Vosk)"

    print("\n" + "=" * 68)
    print("🌸 AIRA Professional Voice Companion & Webapp Hardware Node")
    print(f"   Input Mic    : [{input_dev}] {dev_name} (Gain: {mic_gain:.1f}x Boya Boost)")
    print(f"   Output TTS   : Voice '{voice}' (hi-IN-SwaraNeural | BT Keep-Alive ON)")
    print(f"   AI Engine    : {bot.get_engine_name()}")
    print(f"   Webapp Sync  : {'🟢 Connected' if synced else '🟠 Offline Cache'} ({client.base_url})")
    print(f"   Elder Profile: {elder_name} (Code: {client.access_code})")
    print(f"   Medicines    : {med_count} scheduled doses today")
    print(f"   Doctor       : {doc_str}")
    print(f"   Talk Button  : {btn_summary}")
    print(f"   SOS Button   : {sos_summary}")
    print(f"   Interaction  : {interaction_desc}")
    print("=" * 68 + "\n")

    # Clear any leftover touch/stop/button flags from previous runs
    consume_touch_wake()
    consume_touch_stop()
    if button_watcher:
        button_watcher.clear_events()
    if sos_watcher:
        sos_watcher.clear_events()
    set_recording_state(False)

    # Background hardware SOS push-button monitor (fires immediately anytime)
    sos_monitor_active = threading.Event()
    sos_monitor_active.set()

    def _sos_button_monitor() -> None:
        last_sos_at = 0.0
        while sos_monitor_active.is_set():
            if sos_watcher and sos_ok and sos_watcher.consume_press():
                now_mono = time.monotonic()
                if now_mono - last_sos_at >= 2.5:
                    last_sos_at = now_mono
                    print("\n🚨 [HARDWARE SOS BUTTON PRESSED!] Sending emergency alert...")
                    set_live_status("🚨 HARDWARE SOS EMERGENCY TRIGGERED!")
                    ok_sos = client.trigger_sos(source="device")
                    print(f"🚨 [SOS Sync]: {'Cloud + Caregiver Dashboard alerted!' if ok_sos else 'Queued offline/retrying'}")
                    try:
                        generate_and_play_alarm_chime(sink=sink)
                        sos_msg = f"आपातकाल अलर्ट {elder_name}! मैंने तुरंत आपके परिवार और डॉक्टर को इमरजेंसी एसओएस संदेश भेज दिया है। घबराइए मत, मदद रास्ते में है।"
                        speak_aira(sos_msg, voice=voice, sink=sink)
                    except Exception:
                        pass
                    set_live_status("🚨 SOS ACTIVE — Caregivers Notified!")
            time.sleep(0.05)

    if sos_watcher and sos_ok:
        threading.Thread(target=_sos_button_monitor, daemon=True).start()

    # Step 2: Speak bilingual bootup greeting first so alarm daemon never interrupts it
    greeting = get_proactive_greeting(client)
    print(f"🗣️  AIRA: \"{greeting}\"\n")
    set_live_status("Speaking bilingual bootup greeting...")
    speak_aira(greeting, voice=voice, sink=sink)

    # Step 2b: Speak today's scheduled medicine status + restock alert (and offer Vasundhra Medicos message)
    briefing_text, low_med_names = get_startup_medicine_briefing(client)
    if briefing_text:
        if low_med_names:
            print(f"⚠️  [RESTOCK ALERT]: Low stock for {', '.join(low_med_names)}")
            bot.pending_restock_medicines = low_med_names
        print(f"💊 AIRA Briefing: \"{briefing_text}\"\n")
        set_live_status("Speaking today's medicines & restock status...")
        speak_aira(briefing_text, voice=voice, sink=sink)

        # Quick listen window if low-stock restock was offered for Vasundhra Medicos
        if low_med_names:
            print("👂 Listening briefly if you want to message Vasundhra Medicos...")
            set_live_status("Say 'Yes' to message Vasundhra Medicos...")
            tmp_order_wav = (
                "/tmp/aira_restock_confirm.wav"
                if sys.platform != "win32"
                else os.path.join(os.environ.get("TEMP", "."), "aira_restock_confirm.wav")
            )
            with _mic_lock:
                got_confirm = record_speech_push_to_talk(
                    input_dev,
                    out_wav=tmp_order_wav,
                    max_duration=6.0,
                    silence_timeout=1.3,
                    mic_gain=mic_gain,
                    button_watcher=button_watcher,
                )
            if got_confirm:
                c_tx, c_reply = bot.reply_audio(tmp_order_wav)
                if c_tx and c_tx != "(Unclear audio)" and c_reply:
                    print(f"👤 You : \"{c_tx}\"")
                    print(f"🌸 AIRA: \"{c_reply}\"\n")
                    speak_aira(c_reply, voice=voice, sink=sink)

    set_live_status("Ready: Say 'Hey Aira' / [Enter] / Push Button")

    # Pre-cache wake acknowledgment in background so button/Enter triggers listen in <50ms
    if precache_phrase:
        ack_phrase = "हाँ जी, बताइए?" if voice in ("swara", "priyamvada", "espeak-hi") else "Yes, I'm listening!"
        threading.Thread(
            target=lambda: precache_phrase(ack_phrase, voice_key=voice),
            daemon=True,
        ).start()

    # Step 3: Start background medicine alarm daemon
    alarm_daemon = MedicineAlarmDaemon(
        api_client=client,
        bot=bot,
        input_dev=input_dev,
        voice=voice,
        sink=sink,
        mic_gain=mic_gain,
        button_watcher=button_watcher,
    )
    alarm_daemon.start()

    while True:
        try:
            if vosk_model is None and has_tty:
                print("\n👉 Press [ENTER] or Push Button to speak (or type question & press Enter, or tap '🎤 बोलें')...")

            action, payload = _wait_for_interaction(
                input_dev,
                vosk_model,
                has_tty,
                mic_gain=mic_gain,
                button_watcher=button_watcher,
            )

            if action == "exit":
                sos_monitor_active.clear()
                if stop_speaker_keepalive:
                    stop_speaker_keepalive()
                alarm_daemon.stop()
                if button_watcher:
                    button_watcher.stop()
                if sos_watcher:
                    sos_watcher.stop()
                farewell = f"नमस्ते {elder_name}! अपना ख्याल रखिएगा, आपका दिन मंगलमय हो।"
                print(f"🌸 AIRA: \"{farewell}\"")
                speak_aira(farewell, voice=voice, sink=sink)
                break

            if action == "text":
                print(f"👤 You : \"{payload}\"")
                print("⏳ Thinking...")
                reply = bot.reply_text(payload)
                print(f"🌸 AIRA: \"{reply}\"\n")
                speak_aira(reply, voice=voice, sink=sink)
                continue

            # action == "voice_wake": speak short ack (for wake word/touch/Enter/button), then record query
            with _mic_lock:
                if payload.startswith("Wake word") or payload in ("Touchscreen button", "Enter key", "Push button"):
                    ack_prompt = "हाँ जी, बताइए?" if voice in ("swara", "priyamvada", "espeak-hi") else "Yes, I'm listening!"
                    print(f"🗣️  AIRA: \"{ack_prompt}\"")
                    speak_aira(ack_prompt, voice=voice, sink=sink)

                recorded = record_speech_push_to_talk(
                    input_dev,
                    out_wav=DEFAULT_QUERY_WAV,
                    mic_gain=mic_gain,
                    button_watcher=button_watcher,
                )

            if not recorded:
                notify = "माफ़ कीजिए, मुझे आपकी आवाज़ सुनाई नहीं दी। कृपया थोड़ा नज़दीक आकर दोबारा बोलिए।"
                print(f"\n🌸 AIRA: \"{notify}\"")
                speak_aira(notify, voice=voice, sink=sink)
                continue

            print("\n⏳ Processing your voice with Gemini AI...")
            set_live_status("Transcribing & thinking with Gemini AI...")
            transcript, reply = bot.reply_audio(DEFAULT_QUERY_WAV)

            print(f"👤 You : \"{transcript}\"")
            print(f"🌸 AIRA: \"{reply}\"\n")
            set_live_status("Speaking answer on Mivi Play...")
            speak_aira(reply, voice=voice, sink=sink)
            set_live_status("Ready: Say 'Hey Aira' / [Enter] / Push Button")
            time.sleep(0.3)

        except KeyboardInterrupt:
            sos_monitor_active.clear()
            if stop_speaker_keepalive:
                stop_speaker_keepalive()
            alarm_daemon.stop()
            if button_watcher:
                button_watcher.stop()
            if sos_watcher:
                sos_watcher.stop()
            print("\n🛑 Stopped by user.")
            break
        except Exception as err:
            print(f"⚠️ [Loop Error]: {err}", file=sys.stderr)
            time.sleep(1.0)


def run_terminal_chat(
    voice: str = DEFAULT_VOICE,
    gemini_key: str | None = None,
    openai_key: str | None = None,
    api_url: str | None = None,
    access_code: str | None = None,
    pin: str | None = None,
) -> None:
    """Terminal interactive chat mode (no microphone needed)."""
    client = get_api_client(base_url=api_url, access_code=access_code, pin=pin)
    client.sync_all()
    bot = AiraChatBot(gemini_key=gemini_key, openai_key=openai_key, api_client=client)

    print("\n" + "=" * 60)
    print("⌨️  AIRA Professional Terminal Chat (Webapp Synced)")
    print(f"   Voice: {voice} | AI: {bot.get_engine_name()}")
    print(f"   Elder: {client.get_preferred_name()} | API: {client.base_url}")
    print("   Type message & press Enter. Type 'exit' to quit.")
    print("=" * 60 + "\n")

    greeting = get_proactive_greeting(client)
    print(f"🌸 AIRA: {greeting}\n")
    speak_aira(greeting, voice=voice)

    while True:
        try:
            user_text = input("👤 You: ").strip()
            if not user_text:
                continue
            if user_text.lower() in ("exit", "quit", "q"):
                print("Goodbye!")
                break

            reply = bot.reply_text(user_text)
            print(f"🌸 AIRA: {reply}\n")
            speak_aira(reply, voice=voice)
        except (KeyboardInterrupt, EOFError):
            print("\nExiting chat.")
            break


def main() -> None:
    load_aira_env()
    parser = argparse.ArgumentParser(description="AIRA Professional Voice Companion & Webapp Node")
    parser.add_argument("mode", nargs="?", default="voice", choices=["voice", "chat", "terminal"], help="Mode (default: voice)")
    parser.add_argument("--device", "-d", default=os.environ.get("AIRA_MIC_DEVICE"), help="Microphone device index or name (e.g. 'USB' or 1)")
    parser.add_argument("--sink", "-s", default=os.environ.get("AIRA_AUDIO_SINK"), help="PulseAudio/PipeWire sink name or index")
    parser.add_argument("--model", "-m", default=get_best_vosk_model_path(), help="Path to Vosk speech model")
    parser.add_argument("--voice", "-v", default=os.environ.get("AIRA_VOICE") or DEFAULT_VOICE, choices=["swara", "neerja", "priyamvada", "espeak-hi", "espeak-en"], help="Voice profile")
    parser.add_argument("--gemini-key", default=os.environ.get("GEMINI_API_KEY"), help="Google Gemini API key")
    parser.add_argument("--openai-key", default=os.environ.get("OPENAI_API_KEY"), help="OpenAI API key")
    parser.add_argument("--api-url", default=os.environ.get("AIRA_API_URL") or DEFAULT_API_URL, help="AIRA FastAPI backend URL")
    parser.add_argument("--access-code", default=os.environ.get("AIRA_ACCESS_CODE") or "AIRA-7K3Q", help="Elder access code")
    parser.add_argument("--pin", default=os.environ.get("AIRA_PIN") or "1234", help="Elder 4-digit PIN")
    parser.add_argument("--text-mode", action="store_true", help="Run interactive terminal text chat")
    parser.add_argument("--wake-word", dest="wake_word", action="store_true", default=True, help="Enable hands-free 'Hey Aira' wake word + [Enter] hybrid mode (default)")
    parser.add_argument("--push-to-talk", dest="wake_word", action="store_false", help="Disable passive wake word and use [Enter]/touch trigger only")
    parser.add_argument("--wait-network", action="store_true", help="Wait for internet and wake backend API before greeting")
    parser.add_argument("--wait-timeout", type=int, default=90, help="Max seconds to wait for network/backend on boot (default: 90)")
    parser.add_argument("--mic-gain", type=float, default=DEFAULT_MIC_GAIN, help="Software mic preamp gain for quiet Boya mics (default: 2.5)")
    parser.add_argument("--button-gpio", default=os.environ.get("AIRA_BUTTON_GPIO", str(DEFAULT_BUTTON_GPIO)), help="BCM GPIO pin for 2-wire Talk push button to GND (default: 26 / Physical Pin 37; 'off' to disable)")
    parser.add_argument("--sos-gpio", default=os.environ.get("AIRA_SOS_GPIO", str(DEFAULT_SOS_GPIO)), help="BCM GPIO pin for 2-wire SOS emergency push button to GND (default: 5 / Physical Pin 29; 'off' to disable)")
    parser.add_argument("--auto-boot", action="store_true", help="Boot mode: waits for network/Render backend and enables hands-free wake word")

    args = parser.parse_args()

    if args.text_mode or args.mode == "terminal":
        run_terminal_chat(
            voice=args.voice,
            gemini_key=args.gemini_key,
            openai_key=args.openai_key,
            api_url=args.api_url,
            access_code=args.access_code,
            pin=args.pin,
        )
    else:
        run_chat_loop(
            device_hint=args.device,
            sink=args.sink,
            model_path=args.model,
            voice=args.voice,
            gemini_key=args.gemini_key,
            openai_key=args.openai_key,
            api_url=args.api_url,
            access_code=args.access_code,
            pin=args.pin,
            wake_word=args.wake_word or args.auto_boot,
            wait_network=args.wait_network or args.auto_boot,
            wait_timeout=args.wait_timeout,
            mic_gain=args.mic_gain,
            button_gpio=args.button_gpio,
            sos_gpio=args.sos_gpio,
        )


cmd_chat_loop = run_chat_loop


if __name__ == "__main__":
    main()
