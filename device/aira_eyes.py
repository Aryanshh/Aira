#!/usr/bin/env python3
"""
AIRA Live Expressive Eyes for 3.5-inch ILI9486 SPI LCD (/dev/fb1, 480x320)
==========================================================================
Runs directly on the Raspberry Pi SPI LCD framebuffer (/dev/fb1) so:
  - SSH, Raspberry Pi Connect Shell, and Pi Connect Desktop keep NORMAL desktop resolution.
  - The 3.5" ILI9486 + XPT2046 screen renders smooth, zero-lag animated AIRA eyes locally.
  - Pure NumPy RGB565 dirty-row updates keep CPU <5% on Raspberry Pi 3B+ and maximize SPI FPS.

Modes:
  python device/aira_eyes.py            # Auto-detect ILI9486 /dev/fb1 (falls back to --window on desktop)
  python device/aira_eyes.py --fb /dev/fb1
  python device/aira_eyes.py --window   # Preview 480x320 eyes in a desktop Tkinter window
"""

from __future__ import annotations

import argparse
import glob
import math
import os
import random
import select
import struct
import sys
import threading
import time
from dataclasses import dataclass
from typing import Optional, Tuple

import numpy as np

try:
    from aira_client import (
        get_live_status,
        is_recording_active,
        signal_touch_stop,
        signal_touch_wake,
    )
except ImportError:
    get_live_status = lambda: ""  # noqa: E731
    is_recording_active = lambda: False  # noqa: E731
    signal_touch_wake = lambda: None  # noqa: E731
    signal_touch_stop = lambda: None  # noqa: E731


WIDTH = 480
HEIGHT = 320

# Eye states
STATE_IDLE = "idle"
STATE_LISTENING = "listening"
STATE_THINKING = "thinking"
STATE_SPEAKING = "speaking"
STATE_HAPPY = "happy"
STATE_SOS = "sos"
STATE_BOOTING = "booting"

STATE_COLORS: dict[str, tuple[int, int, int]] = {
    STATE_IDLE: (46, 213, 255),       # Crisp glowing cyan
    STATE_LISTENING: (52, 245, 165),  # Vibrant emerald mint
    STATE_THINKING: (255, 196, 61),   # Warm amber gold
    STATE_SPEAKING: (92, 225, 255),   # Bright sky cyan
    STATE_HAPPY: (92, 240, 210),      # Aqua joy
    STATE_SOS: (255, 56, 72),         # Emergency crimson
    STATE_BOOTING: (255, 175, 75),    # Soft warm amber
}

BG_RGB = (6, 10, 18)
HUD_BG_RGB = (10, 15, 26)
HUD_MUTED_RGB = (130, 148, 172)

# Minimal 5x7 uppercase/ASCII pixel font for zero-dependency HUD line at y=292..306
_FONT_5X7: dict[str, tuple[int, ...]] = {
    " ": (0x00, 0x00, 0x00, 0x00, 0x00),
    ".": (0x00, 0x60, 0x60, 0x00, 0x00),
    ":": (0x00, 0x36, 0x36, 0x00, 0x00),
    "-": (0x08, 0x08, 0x08, 0x08, 0x08),
    "/": (0x20, 0x10, 0x08, 0x04, 0x02),
    "!": (0x00, 0x00, 0x5F, 0x00, 0x00),
    "?": (0x02, 0x01, 0x51, 0x09, 0x06),
    "(": (0x00, 0x1C, 0x22, 0x41, 0x00),
    ")": (0x00, 0x41, 0x22, 0x1C, 0x00),
    "0": (0x3E, 0x51, 0x49, 0x45, 0x3E),
    "1": (0x00, 0x42, 0x7F, 0x40, 0x00),
    "2": (0x42, 0x61, 0x51, 0x49, 0x46),
    "3": (0x21, 0x41, 0x45, 0x4B, 0x31),
    "4": (0x18, 0x14, 0x12, 0x7F, 0x10),
    "5": (0x27, 0x45, 0x45, 0x45, 0x39),
    "6": (0x3C, 0x4A, 0x49, 0x49, 0x30),
    "7": (0x01, 0x71, 0x09, 0x05, 0x03),
    "8": (0x36, 0x49, 0x49, 0x49, 0x36),
    "9": (0x06, 0x49, 0x49, 0x29, 0x1E),
    "A": (0x7E, 0x11, 0x11, 0x11, 0x7E),
    "B": (0x7F, 0x49, 0x49, 0x49, 0x36),
    "C": (0x3E, 0x41, 0x41, 0x41, 0x22),
    "D": (0x7F, 0x41, 0x41, 0x22, 0x1C),
    "E": (0x7F, 0x49, 0x49, 0x49, 0x41),
    "F": (0x7F, 0x09, 0x09, 0x09, 0x01),
    "G": (0x3E, 0x41, 0x49, 0x49, 0x7A),
    "H": (0x7F, 0x08, 0x08, 0x08, 0x7F),
    "I": (0x00, 0x41, 0x7F, 0x41, 0x00),
    "J": (0x20, 0x40, 0x41, 0x3F, 0x01),
    "K": (0x7F, 0x08, 0x14, 0x22, 0x41),
    "L": (0x7F, 0x40, 0x40, 0x40, 0x40),
    "M": (0x7F, 0x02, 0x0C, 0x02, 0x7F),
    "N": (0x7F, 0x04, 0x08, 0x10, 0x7F),
    "O": (0x3E, 0x41, 0x41, 0x41, 0x3E),
    "P": (0x7F, 0x09, 0x09, 0x09, 0x06),
    "Q": (0x3E, 0x41, 0x51, 0x21, 0x5E),
    "R": (0x7F, 0x09, 0x19, 0x29, 0x46),
    "S": (0x46, 0x49, 0x49, 0x49, 0x31),
    "T": (0x01, 0x01, 0x7F, 0x01, 0x01),
    "U": (0x3F, 0x40, 0x40, 0x40, 0x3F),
    "V": (0x1F, 0x20, 0x40, 0x20, 0x1F),
    "W": (0x3F, 0x40, 0x38, 0x40, 0x3F),
    "X": (0x63, 0x14, 0x08, 0x14, 0x63),
    "Y": (0x07, 0x08, 0x70, 0x08, 0x07),
    "Z": (0x61, 0x51, 0x49, 0x45, 0x43),
}


def classify_aira_state(status_text: str, recording: bool) -> str:
    """Maps live status file text & recording flag to an expressive AIRA eye state."""
    low = (status_text or "").lower()
    if "sos" in low or "emergency" in low:
        return STATE_SOS
    if recording or "recording" in low or "listening" in low or "say 'yes'" in low:
        return STATE_LISTENING
    if any(k in low for k in ("thinking", "generating", "transcribing", "uploading", "sending")):
        return STATE_THINKING
    if any(k in low for k in ("speaking", "reply", "reminder", "greeting", "briefing")):
        return STATE_SPEAKING
    if any(k in low for k in ("taken", "logged", "saved", "ordered", "great")):
        return STATE_HAPPY
    if any(k in low for k in ("waiting", "boot", "connecting wi-fi", "waking")):
        return STATE_BOOTING
    return STATE_IDLE


def _draw_bitmap_text(
    buf_rgb: np.ndarray,
    text: str,
    x: int,
    y: int,
    color: tuple[int, int, int],
    scale: int = 2,
) -> None:
    """Draws crisp ASCII text into RGB buffer using built-in 5x7 font."""
    h, w, _ = buf_rgb.shape
    cursor_x = x
    for ch in text.upper():
        glyph = _FONT_5X7.get(ch, _FONT_5X7[" "])
        for col_idx, col_bits in enumerate(glyph):
            px_base = cursor_x + col_idx * scale
            if px_base + scale <= 0 or px_base >= w:
                continue
            for row_idx in range(7):
                if (col_bits >> row_idx) & 1:
                    py_base = y + row_idx * scale
                    if 0 <= py_base and py_base + scale <= h:
                        buf_rgb[py_base:py_base + scale, max(0, px_base):min(w, px_base + scale)] = color
        cursor_x += 6 * scale
        if cursor_x >= w - 8:
            break


class EyeRenderer:
    """Fast ROI-based NumPy renderer for 480x320 animated AIRA eyes."""

    EYE_BAND_Y0 = 28
    EYE_BAND_Y1 = 266
    HUD_Y0 = 280
    HUD_Y1 = 320

    def __init__(self, width: int = WIDTH, height: int = HEIGHT) -> None:
        self.width = width
        self.height = height
        self.frame_rgb = np.empty((height, width, 3), dtype=np.uint8)
        self.frame_rgb[:, :] = BG_RGB
        self.frame_rgb[self.HUD_Y0:, :] = HUD_BG_RGB

        # Precompute ROI grid once for fast per-frame math
        band_h = self.EYE_BAND_Y1 - self.EYE_BAND_Y0
        self.roi_y = np.arange(self.EYE_BAND_Y0, self.EYE_BAND_Y1, dtype=np.float32)[:, None]
        self.roi_x = np.arange(0, width, dtype=np.float32)[None, :]
        self.band_rgb = np.empty((band_h, width, 3), dtype=np.uint8)

        # Animation kinematics
        now = time.monotonic()
        self.state = STATE_IDLE
        self.look_x = 0.0
        self.look_y = 0.0
        self.target_look_x = 0.0
        self.target_look_y = 0.0
        self.next_glance_at = now + 2.2
        self.next_blink_at = now + 3.4
        self.blink_started_at = 0.0
        self.is_blinking = False
        self.last_hud_key: tuple[str, str, str] | None = None

        # Current smoothed eye color & openness
        self.cur_color = np.array(STATE_COLORS[STATE_IDLE], dtype=np.float32)

    def _update_kinematics(self, now: float, state: str) -> tuple[float, float, float, float]:
        """Returns (openness, bounce_y, pulse_scale, smile_arch)."""
        self.state = state

        # 1. Blink scheduling (disabled during SOS pulse)
        if state == STATE_SOS:
            self.is_blinking = False
            openness = 0.92 + 0.08 * math.sin(now * 9.0)
        else:
            if not self.is_blinking and now >= self.next_blink_at:
                self.is_blinking = True
                self.blink_started_at = now
            if self.is_blinking:
                elapsed = now - self.blink_started_at
                dur = 0.19
                if elapsed >= dur:
                    self.is_blinking = False
                    self.next_blink_at = now + random.uniform(2.6, 5.4)
                    openness = 1.0
                else:
                    # Smooth close-open curve
                    phase = math.sin(math.pi * (elapsed / dur))
                    openness = max(0.06, 1.0 - 0.94 * phase)
            else:
                openness = 1.0

        # 2. Gaze target selection by state
        if state == STATE_THINKING:
            self.target_look_x = 18.0 * math.sin(now * 2.4)
            self.target_look_y = -11.0 + 3.0 * math.cos(now * 1.7)
            openness *= 0.86
        elif state == STATE_LISTENING:
            self.target_look_x = 0.0
            self.target_look_y = -2.0
        elif state == STATE_SPEAKING:
            self.target_look_x = 4.0 * math.sin(now * 3.1)
            self.target_look_y = 0.0
        elif state == STATE_SOS:
            self.target_look_x = 0.0
            self.target_look_y = 0.0
        elif state == STATE_BOOTING:
            self.target_look_x = 16.0 * math.sin(now * 1.8)
            self.target_look_y = 0.0
        else:
            if now >= self.next_glance_at:
                choice = random.random()
                if choice < 0.45:
                    self.target_look_x, self.target_look_y = 0.0, 0.0
                else:
                    self.target_look_x = random.uniform(-16.0, 16.0)
                    self.target_look_y = random.uniform(-7.0, 6.0)
                self.next_glance_at = now + random.uniform(1.8, 4.2)

        # Smooth exponential ease toward target gaze
        self.look_x += (self.target_look_x - self.look_x) * 0.28
        self.look_y += (self.target_look_y - self.look_y) * 0.28

        # 3. Expressive secondary motion
        bounce_y = 0.0
        pulse_scale = 1.0
        smile_arch = 0.0
        if state == STATE_SPEAKING:
            bounce_y = -5.0 * abs(math.sin(now * 7.2))
            smile_arch = 0.34
        elif state == STATE_HAPPY:
            bounce_y = -6.0 * abs(math.sin(now * 4.5))
            smile_arch = 0.52
        elif state == STATE_LISTENING:
            pulse_scale = 1.04 + 0.04 * math.sin(now * 5.0)
        elif state == STATE_SOS:
            pulse_scale = 1.05 + 0.06 * math.sin(now * 10.0)

        target_rgb = np.array(STATE_COLORS.get(state, STATE_COLORS[STATE_IDLE]), dtype=np.float32)
        self.cur_color += (target_rgb - self.cur_color) * 0.30

        return openness, bounce_y, pulse_scale, smile_arch

    def render_frame(
        self,
        state: str,
        status_label: str = "READY • HEY AIRA",
        now: float | None = None,
    ) -> np.ndarray:
        """Renders one 480x320 RGB888 frame in-place and returns self.frame_rgb."""
        t = time.monotonic() if now is None else now
        openness, bounce_y, pulse_scale, smile_arch = self._update_kinematics(t, state)

        # Base geometry for balanced wide-screen 480x320 eyes
        base_hw = 48.0 * pulse_scale
        base_hh = 62.0 * openness * pulse_scale
        corner_r = min(24.0, base_hw * 0.65, max(3.5, base_hh * 0.82))

        left_cx = 152.0 + self.look_x
        right_cx = 328.0 + self.look_x
        cy = 144.0 + self.look_y + bounce_y

        # Reset band to solid background
        self.band_rgb[:, :] = BG_RGB

        # Compute rounded-rect mask for left & right eye simultaneously
        dx_l = np.maximum(np.abs(self.roi_x - left_cx) - (base_hw - corner_r), 0.0)
        dx_r = np.maximum(np.abs(self.roi_x - right_cx) - (base_hw - corner_r), 0.0)
        dx = np.minimum(dx_l, dx_r)
        dy = np.maximum(np.abs(self.roi_y - cy) - max(1.0, base_hh - corner_r), 0.0)

        dist2 = dx * dx + dy * dy
        eye_mask = dist2 <= (corner_r * corner_r)

        # Happy / speaking upward cheek curve cutout on lower edge
        if smile_arch > 0.0 and openness > 0.35:
            cheek_offset = (1.0 - smile_arch) * base_hh + 34.0
            rx_l = (self.roi_x - left_cx) / (base_hw * 1.12)
            rx_r = (self.roi_x - right_cx) / (base_hw * 1.12)
            rx2 = np.minimum(rx_l * rx_l, rx_r * rx_r)
            smile_cut_y = (cy + cheek_offset) + (base_hh * 0.55) * rx2
            eye_mask &= self.roi_y <= smile_cut_y

        # Apply main glowing eye fill
        r_c, g_c, b_c = (int(np.clip(v, 0, 255)) for v in self.cur_color)
        if state == STATE_SOS and math.sin(t * 11.0) < 0.0:
            r_c, g_c, b_c = (180, 22, 34)
        self.band_rgb[eye_mask] = (r_c, g_c, b_c)

        # Crisp subtle white specular highlight on top-left of each eye when open
        if openness > 0.45:
            hx_l = self.roi_x - (left_cx - base_hw * 0.30)
            hx_r = self.roi_x - (right_cx - base_hw * 0.30)
            hy = self.roi_y - (cy - base_hh * 0.35)
            h_mask = (np.minimum(hx_l * hx_l, hx_r * hx_r) + hy * hy) <= 64.0
            self.band_rgb[h_mask & eye_mask] = (232, 250, 255)

        self.frame_rgb[self.EYE_BAND_Y0:self.EYE_BAND_Y1] = self.band_rgb

        # Only redraw bottom HUD strip when text or clock minute changes
        clock_str = time.strftime("%H:%M")
        clean_label = (status_label or "READY").encode("ascii", "ignore").decode("ascii").strip() or "AIRA READY"
        clean_label = clean_label[:26]
        hud_key = (state, clean_label, clock_str)
        if hud_key != self.last_hud_key:
            self.last_hud_key = hud_key
            self.frame_rgb[self.HUD_Y0:, :] = HUD_BG_RGB
            # Thin accent separator line
            self.frame_rgb[self.HUD_Y0:self.HUD_Y0 + 1, :] = (24, 34, 52)
            # Status indicator square dot + label + clock
            self.frame_rgb[293:303, 14:24] = (r_c, g_c, b_c)
            _draw_bitmap_text(self.frame_rgb, f"AIRA {clean_label}", 32, 291, HUD_MUTED_RGB, scale=2)
            _draw_bitmap_text(self.frame_rgb, clock_str, 404, 291, (190, 210, 232), scale=2)

        return self.frame_rgb


@dataclass
class FramebufferInfo:
    dev_path: str
    width: int
    height: int
    bpp: int
    stride: int
    name: str


def _read_sys_text(path: str) -> str:
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            return f.read().strip()
    except Exception:
        return ""


def find_lcd_framebuffer(explicit_fb: str | None = None) -> Optional[FramebufferInfo]:
    """Finds the ILI9486 / SPI 3.5-inch framebuffer (/dev/fb1) without touching desktop /dev/fb0 unless explicit."""
    if sys.platform != "linux":
        return None

    candidates: list[str] = []
    if explicit_fb:
        candidates = [os.path.basename(explicit_fb)]
    else:
        fb_dirs = sorted(glob.glob("/sys/class/graphics/fb[0-9]*"))
        preferred: list[str] = []
        secondary: list[str] = []
        for fb_dir in fb_dirs:
            fb_id = os.path.basename(fb_dir)
            fb_name = _read_sys_text(os.path.join(fb_dir, "name")).lower()
            vsize = _read_sys_text(os.path.join(fb_dir, "virtual_size"))
            if any(k in fb_name for k in ("ili9486", "waveshare", "fbtft", "piscreen", "fb_ili")):
                preferred.append(fb_id)
            elif fb_id != "fb0" and vsize in ("480,320", "320,480"):
                secondary.append(fb_id)
            elif fb_id == "fb1":
                secondary.append(fb_id)
        candidates = preferred + secondary

    for fb_id in candidates:
        dev_path = f"/dev/{fb_id}"
        sys_dir = f"/sys/class/graphics/{fb_id}"
        if not os.path.exists(dev_path) or not os.path.isdir(sys_dir):
            continue
        vsize = _read_sys_text(os.path.join(sys_dir, "virtual_size"))
        bpp_str = _read_sys_text(os.path.join(sys_dir, "bits_per_pixel"))
        stride_str = _read_sys_text(os.path.join(sys_dir, "stride"))
        name = _read_sys_text(os.path.join(sys_dir, "name")) or fb_id
        try:
            w_s, h_s = vsize.split(",", 1)
            w, h = int(w_s), int(h_s)
            bpp = int(bpp_str or "16")
            stride = int(stride_str or str(w * (bpp // 8)))
        except Exception:
            continue
        return FramebufferInfo(dev_path=dev_path, width=w, height=h, bpp=bpp, stride=stride, name=name)

    return None


def rgb888_to_rgb565(rgb: np.ndarray) -> np.ndarray:
    """Converts HxWx3 uint8 RGB to HxW little-endian uint16 RGB565."""
    r = (rgb[:, :, 0].astype(np.uint16) >> 3) << 11
    g = (rgb[:, :, 1].astype(np.uint16) >> 2) << 5
    b = rgb[:, :, 2].astype(np.uint16) >> 3
    return (r | g | b).astype("<u2")


class FramebufferOutput:
    """Writes dirty row spans directly to /dev/fb1 for minimum SPI bandwidth."""

    def __init__(self, info: FramebufferInfo) -> None:
        self.info = info
        flags = os.O_RDWR | getattr(os, "O_BINARY", 0)
        self.fd = os.open(info.dev_path, flags)
        self._prev_bytes: Optional[np.ndarray] = None
        self._rotate_90 = info.width == HEIGHT and info.height == WIDTH

        # Try hiding tty cursor blink if fbcon happens to touch framebuffer
        try:
            with open("/sys/class/graphics/fbcon/cursor_blink", "w", encoding="utf-8") as f:
                f.write("0\n")
        except Exception:
            pass

    def _write_at(self, data: bytes, offset: int) -> None:
        if hasattr(os, "pwrite"):
            os.pwrite(self.fd, data, offset)
        else:
            os.lseek(self.fd, offset, os.SEEK_SET)
            os.write(self.fd, data)

    def push_frame(self, rgb_480x320: np.ndarray) -> None:
        src = rgb_480x320
        if self._rotate_90:
            src = np.ascontiguousarray(np.rot90(src, k=1))
        elif src.shape[1] != self.info.width or src.shape[0] != self.info.height:
            # Crop/center safely if display dimensions differ slightly
            out = np.zeros((self.info.height, self.info.width, 3), dtype=np.uint8)
            ch = min(self.info.height, src.shape[0])
            cw = min(self.info.width, src.shape[1])
            out[:ch, :cw] = src[:ch, :cw]
            src = out

        if self.info.bpp == 16:
            px = rgb888_to_rgb565(src)
            row_bytes = px.view(np.uint8).reshape(self.info.height, -1)
        else:
            # 32bpp BGRA/BGRX
            bgra = np.empty((self.info.height, self.info.width, 4), dtype=np.uint8)
            bgra[:, :, 0] = src[:, :, 2]
            bgra[:, :, 1] = src[:, :, 1]
            bgra[:, :, 2] = src[:, :, 0]
            bgra[:, :, 3] = 255
            row_bytes = bgra.reshape(self.info.height, -1)

        if self.info.stride > row_bytes.shape[1]:
            padded = np.zeros((self.info.height, self.info.stride), dtype=np.uint8)
            padded[:, :row_bytes.shape[1]] = row_bytes
            row_bytes = padded

        if self._prev_bytes is None:
            self._write_at(row_bytes.tobytes(), 0)
            self._prev_bytes = row_bytes.copy()
            return

        changed_rows = np.flatnonzero(np.any(row_bytes != self._prev_bytes, axis=1))
        if changed_rows.size == 0:
            return

        # Coalesce contiguous rows into minimal write spans
        start = int(changed_rows[0])
        end = start
        stride = self.info.stride
        for r in changed_rows[1:]:
            r_int = int(r)
            if r_int == end + 1:
                end = r_int
            else:
                self._write_at(row_bytes[start:end + 1].tobytes(), start * stride)
                start = end = r_int
        self._write_at(row_bytes[start:end + 1].tobytes(), start * stride)
        self._prev_bytes[changed_rows] = row_bytes[changed_rows]

    def close(self) -> None:
        try:
            os.close(self.fd)
        except Exception:
            pass


def start_touch_tap_watcher(stop_event: threading.Event) -> None:
    """Listens directly to XPT2046 /dev/input/event* taps on Linux so touching the eyes wakes AIRA."""
    if sys.platform != "linux":
        return

    touch_dev: Optional[str] = None
    for ev_dir in sorted(glob.glob("/sys/class/input/event*")):
        ev_name = os.path.basename(ev_dir)
        dev_label = _read_sys_text(os.path.join(ev_dir, "device/name")).lower()
        if any(k in dev_label for k in ("ads7846", "xpt2046", "touch", "waveshare")):
            cand = f"/dev/input/{ev_name}"
            if os.path.exists(cand):
                touch_dev = cand
                break

    if not touch_dev:
        return

    ev_fmt = "llHHi" if struct.calcsize("l") == 8 else "iiHHi"
    ev_size = struct.calcsize(ev_fmt)

    def _watch() -> None:
        try:
            fd = os.open(touch_dev, os.O_RDONLY | os.O_NONBLOCK)
        except Exception:
            return
        last_tap = 0.0
        try:
            while not stop_event.is_set():
                rlist, _, _ = select.select([fd], [], [], 0.35)
                if not rlist:
                    continue
                try:
                    data = os.read(fd, ev_size * 16)
                except BlockingIOError:
                    continue
                for off in range(0, len(data) - ev_size + 1, ev_size):
                    _, _, ev_type, ev_code, ev_val = struct.unpack_from(ev_fmt, data, off)
                    # EV_KEY (1) + BTN_TOUCH (330) press (1)
                    if ev_type == 1 and ev_code == 330 and ev_val == 1:
                        now = time.monotonic()
                        if now - last_tap >= 0.45:
                            last_tap = now
                            if is_recording_active():
                                signal_touch_stop()
                            else:
                                signal_touch_wake()
        finally:
            try:
                os.close(fd)
            except Exception:
                pass

    threading.Thread(target=_watch, daemon=True).start()


def _current_state_and_label() -> tuple[str, str]:
    status = get_live_status()
    rec = is_recording_active()
    state = classify_aira_state(status, rec)
    if state == STATE_SOS:
        label = "SOS ACTIVE!"
    elif state == STATE_LISTENING:
        label = "LISTENING..."
    elif state == STATE_THINKING:
        label = "THINKING..."
    elif state == STATE_SPEAKING:
        label = "SPEAKING"
    elif state == STATE_BOOTING:
        label = "CONNECTING..."
    else:
        label = "READY"
    return state, label


def run_framebuffer_loop(fb_info: FramebufferInfo, fps: float = 24.0) -> None:
    """Renders 480x320 animated eyes directly to the SPI LCD framebuffer."""
    renderer = EyeRenderer()
    out = FramebufferOutput(fb_info)
    stop_event = threading.Event()
    start_touch_tap_watcher(stop_event)

    print(
        f"👀 AIRA Live Eyes active on {fb_info.dev_path} ({fb_info.name}, {fb_info.width}x{fb_info.height} {fb_info.bpp}bpp @ {fps:.0f}fps)",
        flush=True,
    )
    frame_dt = 1.0 / max(5.0, fps)
    try:
        while not stop_event.is_set():
            t0 = time.monotonic()
            state, label = _current_state_and_label()
            rgb = renderer.render_frame(state, status_label=label, now=t0)
            out.push_frame(rgb)
            sleep_for = frame_dt - (time.monotonic() - t0)
            if sleep_for > 0.002:
                time.sleep(sleep_for)
    except KeyboardInterrupt:
        pass
    finally:
        stop_event.set()
        out.close()


def run_window_loop(fps: float = 24.0, fullscreen: bool = False) -> None:
    """Preview/desktop Tkinter window mode (uses normal desktop window without altering SSH/display size)."""
    import tkinter as tk

    root = tk.Tk()
    root.title("AIRA Live Eyes (3.5\" Preview)")
    root.configure(bg="#060A12")
    if fullscreen:
        root.attributes("-fullscreen", True)
    else:
        root.geometry(f"{WIDTH}x{HEIGHT}")
        root.resizable(False, False)

    lbl = tk.Label(root, bg="#060A12", borderwidth=0, highlightthickness=0)
    lbl.pack(fill=tk.BOTH, expand=True)

    renderer = EyeRenderer()
    ppm_header = f"P6\n{WIDTH} {HEIGHT}\n255\n".encode("ascii")
    interval_ms = max(20, int(1000.0 / max(5.0, fps)))

    def _on_tap(_evt: object = None) -> None:
        if is_recording_active():
            signal_touch_stop()
        else:
            signal_touch_wake()

    lbl.bind("<Button-1>", _on_tap)
    root.bind("<Escape>", lambda _e: root.destroy())

    photo_ref: dict[str, Optional[tk.PhotoImage]] = {"img": None}

    def _tick() -> None:
        state, label = _current_state_and_label()
        rgb = renderer.render_frame(state, status_label=label)
        img = tk.PhotoImage(data=ppm_header + rgb.tobytes(), format="PPM")
        photo_ref["img"] = img
        lbl.configure(image=img)
        root.after(interval_ms, _tick)

    _tick()
    root.mainloop()


def main() -> None:
    parser = argparse.ArgumentParser(description="AIRA Zero-Lag Live Eyes for 3.5-inch ILI9486 LCD")
    parser.add_argument("--fb", default=None, help="Explicit framebuffer path (e.g. /dev/fb1)")
    parser.add_argument("--fps", type=float, default=24.0, help="Target eye animation FPS (default: 24)")
    parser.add_argument("--window", action="store_true", help="Run inside a 480x320 desktop window instead of /dev/fb1")
    parser.add_argument("--fullscreen", action="store_true", help="Fullscreen desktop window when using --window")
    args = parser.parse_args()

    if args.window:
        run_window_loop(fps=args.fps, fullscreen=args.fullscreen)
        return

    fb_info = find_lcd_framebuffer(args.fb)
    if fb_info is not None:
        run_framebuffer_loop(fb_info, fps=args.fps)
        return

    if os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY") or sys.platform == "win32":
        print("Notice: No SPI /dev/fb1 found; opening 480x320 preview window.", file=sys.stderr)
        run_window_loop(fps=args.fps, fullscreen=args.fullscreen)
    else:
        print(
            "Error: Could not find SPI 3.5\" framebuffer (/dev/fb1).\n"
            "Ensure dtoverlay=waveshare35a:rotate=90,swapxy=1 and dtparam=spi=on are enabled in /boot/firmware/config.txt.",
            file=sys.stderr,
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
