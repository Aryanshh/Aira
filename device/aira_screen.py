#!/usr/bin/env python3
"""
AIRA 3.5-inch Touchscreen Tabletop Companion (480x320)
Designed for Raspberry Pi 3B+ with 3.5" TFT LCD (SPI/HDMI).

Features:
  - Optimized for 480x320 touch resolution with large, accessible buttons (WCAG AAA).
  - Real-time sync with AIRA backend (doses, profile, contacts, SOS).
  - 1-Tap medicine confirmation ("दवा ले ली") with instant cloud sync & chime.
  - Large red Emergency SOS trigger with audible siren and doctor hotline.
  - Live clock, date in Hindi/English, and connectivity status indicator.
  - Low-CPU, low-RAM Tkinter engine (zero GPU overhead on Pi 3B+).
"""

from __future__ import annotations

import argparse
import datetime
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
from typing import Any, Dict, List, Optional

try:
    import tkinter as tk
    from tkinter import font as tkfont
except ImportError:
    print("Error: tkinter is required. On Raspberry Pi, run: sudo apt install python3-tk", file=sys.stderr)
    sys.exit(1)

# Import AIRA API client and audio engine
try:
    from aira_client import (
        AiraApiClient,
        DEFAULT_API_URL,
        get_live_status,
        is_recording_active,
        load_aira_env,
        read_console_tail,
        reset_console_log,
        signal_touch_stop,
        signal_touch_wake,
    )
except ImportError:
    AiraApiClient = None
    DEFAULT_API_URL = "https://aira-api-xszs.onrender.com"
    get_live_status = lambda: ""  # noqa: E731
    is_recording_active = lambda: False  # noqa: E731
    load_aira_env = lambda: []  # noqa: E731
    read_console_tail = lambda max_lines=120: []  # noqa: E731
    reset_console_log = lambda header=None: None  # noqa: E731
    signal_touch_stop = lambda: None  # noqa: E731
    signal_touch_wake = lambda: None  # noqa: E731

try:
    from aira_tts import play_audio, speak
except ImportError:
    play_audio = None
    speak = None


# Theme Colors
BG_APP = "#FFF9F3"          # Soft warm cream
BG_CARD = "#FFFFFF"         # Crisp white card
TEXT_PRIMARY = "#1C1917"    # Deep stone 900
TEXT_SECONDARY = "#78716C"  # Stone 500
PRIMARY = "#C2410C"         # Terracotta primary
PRIMARY_SOFT = "#FFEDD5"    # Soft peach/terracotta tint
ACCENT_GREEN = "#059669"    # Emerald 600
ACCENT_GREEN_SOFT = "#D1FAE5"
DANGER_RED = "#DC2626"      # Emergency SOS red
BORDER_COLOR = "#E7E5E4"    # Subtle stone border


class AiraScreenApp:
    def __init__(
        self,
        root: tk.Tk,
        api_client: Optional[AiraApiClient] = None,
        fullscreen: bool = False,
        half_screen: bool = False,
        half_pos: str = "top",
        split_cmd: bool = False,
        cmd_only: bool = False,
        log_file: str | None = None,
        enable_audio: bool = True,
    ) -> None:
        self.root = root
        self.api_client = api_client
        self.enable_audio = enable_audio
        self.is_split_cmd = split_cmd and not cmd_only
        self.is_cmd_only = cmd_only
        self.is_half_screen = half_screen and not split_cmd and not cmd_only
        self.is_fullscreen = fullscreen and not self.is_half_screen
        self.is_compact = self.is_half_screen or self.is_split_cmd
        self.half_pos = half_pos
        self.log_file = os.path.expanduser(log_file or "~/aira/logs/aira-chat.log")
        self.cmd_maximized = False
        self._last_cmd_snapshot: tuple[str, ...] = ()
        self._last_live_status = ""
        self._tail_proc: Optional[subprocess.Popen[str]] = None
        self._tail_queue: queue.Queue[str] = queue.Queue()
        self._tail_lines: List[str] = []
        self._using_live_tail = False

        # Screen geometry configuration for 3.5" (480x320) or Half Screen / Split CMD
        self.root.title("AIRA Companion + Live CMD")
        self.root.configure(bg="#0A0E14" if (self.is_split_cmd or self.is_cmd_only) else BG_APP)
        self._apply_window_geometry()

        # Bind Esc to toggle fullscreen/half-screen, and Enter/Space to toggle speak/answer
        self.root.bind("<Escape>", lambda e: self.toggle_fullscreen())
        for key_seq in ("<Return>", "<KP_Enter>", "<space>"):
            self.root.bind_all(key_seq, self._on_enter_key)

        # State
        self.elder_name = "दादाजी"
        self.language = "hi"
        self.current_doses: List[Dict[str, Any]] = []
        self.active_dose_idx = 0
        self.is_online = False
        self.last_sync_time = time.time()
        self.sos_active = False

        # Adaptive fonts (compact crisp sizing in half-screen / split-cmd mode)
        if self.is_compact:
            self.font_time = tkfont.Font(family="Arial", size=10, weight="bold")
            self.font_header = tkfont.Font(family="Arial", size=9, weight="bold")
            self.font_title = tkfont.Font(family="Arial", size=11, weight="bold")
            self.font_body = tkfont.Font(family="Arial", size=8, weight="normal")
            self.font_button = tkfont.Font(family="Arial", size=9, weight="bold")
            self.font_small = tkfont.Font(family="Arial", size=8, weight="bold")
        else:
            self.font_time = tkfont.Font(family="Arial", size=13, weight="bold")
            self.font_header = tkfont.Font(family="Arial", size=11, weight="bold")
            self.font_title = tkfont.Font(family="Arial", size=14, weight="bold")
            self.font_body = tkfont.Font(family="Arial", size=10, weight="normal")
            self.font_button = tkfont.Font(family="Arial", size=11, weight="bold")
            self.font_small = tkfont.Font(family="Arial", size=9, weight="normal")

        mono_family = "DejaVu Sans Mono" if sys.platform != "win32" else "Consolas"
        self.font_cmd = tkfont.Font(family=mono_family, size=8, weight="normal")
        self.font_cmd_bold = tkfont.Font(family=mono_family, size=8, weight="bold")

        # Build UI layout
        self.ui_container: Optional[tk.Frame] = None
        self.cmd_container: Optional[tk.Frame] = None
        self.cmd_text: Optional[tk.Text] = None
        self.lbl_cmd_live: Optional[tk.Label] = None
        self.btn_cmd_max: Optional[tk.Button] = None

        if self.is_cmd_only:
            self._build_cmd_console(self.root, use_grid=False)
        elif self.is_split_cmd:
            self.root.grid_columnconfigure(0, weight=1)
            self.root.grid_rowconfigure(0, weight=1, uniform="half")
            self.root.grid_rowconfigure(1, weight=1, uniform="half")
            self.ui_container = tk.Frame(self.root, bg=BG_APP)
            self.ui_container.grid(row=0, column=0, sticky="nsew")
            self._build_top_bar(self.ui_container)
            self._build_main_stage(self.ui_container)
            self._build_bottom_bar(self.ui_container)
            self._build_cmd_console(self.root, use_grid=True)
        else:
            self._build_top_bar(self.root)
            self._build_main_stage(self.root)
            self._build_bottom_bar(self.root)

        # Start background clock tick, live tail -f console & real-time SSE + polling sync
        if not self.is_cmd_only:
            self._tick_clock()
            self._start_sync_thread()
        if self.is_split_cmd or self.is_cmd_only:
            self._start_tail_process()
            self._poll_console_logs()
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

    def _apply_window_geometry(self) -> None:
        """Configures fullscreen, half-screen (50% of 3.5" 480x320), or 50/50 split CMD window."""
        sw = max(480, self.root.winfo_screenwidth() or 480)
        sh = max(320, self.root.winfo_screenheight() or 320)

        if self.is_half_screen:
            self.root.attributes("-fullscreen", False)
            self.root.minsize(220, 140)
            base_w = min(sw, 480)
            base_h = min(sh, 320)
            if self.half_pos in ("left", "right"):
                w = base_w // 2
                h = base_h
                x = 0 if self.half_pos == "left" else (sw - w)
                y = 0
            else:
                w = base_w
                h = base_h // 2
                x = 0
                y = 0 if self.half_pos == "top" else max(0, base_h - h)
            self.root.geometry(f"{w}x{h}+{x}+{y}")
            self.root.config(cursor="")
            self.root.focus_force()
        elif self.is_cmd_only:
            self.root.attributes("-fullscreen", False)
            self.root.minsize(220, 140)
            base_w = min(sw, 480)
            base_h = min(sh, 320)
            h = base_h // 2
            y = max(0, base_h - h)
            self.root.geometry(f"{base_w}x{h}+0+{y}")
            self.root.config(cursor="")
        else:
            self.root.geometry("480x320+0+0")
            self.root.minsize(320, 220)
            if self.is_fullscreen:
                self.root.attributes("-fullscreen", True)
                self.root.config(cursor="none")
                self.root.focus_force()
            else:
                self.root.attributes("-fullscreen", False)
                if self.is_split_cmd and sys.platform == "linux" and sw <= 600:
                    try:
                        self.root.attributes("-zoomed", True)
                    except Exception:
                        pass
                self.root.config(cursor="")
                self.root.focus_force()

    def toggle_fullscreen(self) -> None:
        if self.is_half_screen or self.is_cmd_only:
            self.is_half_screen = False
            self.is_cmd_only = False
            self.is_fullscreen = True
        else:
            self.is_fullscreen = not self.is_fullscreen
        self._apply_window_geometry()

    def _build_top_bar(self, parent: tk.Misc) -> None:
        """Top Status Bar (36px full, 24px compact)."""
        bar_h = 24 if self.is_compact else 36
        pad_y = (3, 1) if self.is_compact else (6, 2)
        self.top_frame = tk.Frame(parent, bg=BG_APP, height=bar_h)
        self.top_frame.pack(side=tk.TOP, fill=tk.X, padx=8 if self.is_compact else 10, pady=pad_y)
        self.top_frame.pack_propagate(False)

        # Left: Logo & Elder Greeting
        self.lbl_greeting = tk.Label(
            self.top_frame,
            text=f"🌸 नमस्ते, {self.elder_name}",
            font=self.font_header,
            bg=BG_APP,
            fg=PRIMARY,
            anchor="w",
        )
        self.lbl_greeting.pack(side=tk.LEFT)

        # Right: Live Clock & Status Dot
        self.right_status_frame = tk.Frame(self.top_frame, bg=BG_APP)
        self.right_status_frame.pack(side=tk.RIGHT)

        self.lbl_status_dot = tk.Label(
            self.right_status_frame,
            text="●",
            font=self.font_header,
            bg=BG_APP,
            fg="#F59E0B",  # Yellow initially
        )
        self.lbl_status_dot.pack(side=tk.LEFT, padx=(0, 4))

        self.lbl_clock = tk.Label(
            self.right_status_frame,
            text="--:--",
            font=self.font_time,
            bg=BG_APP,
            fg=TEXT_PRIMARY,
        )
        self.lbl_clock.pack(side=tk.LEFT)

    def _build_main_stage(self, parent: tk.Misc) -> None:
        """Center Display Stage: stacked card (fullscreen) or compact side-by-side (half/split)."""
        px = 8 if self.is_compact else 10
        py = 2 if self.is_compact else 4
        self.stage_frame = tk.Frame(parent, bg=BG_APP)
        self.stage_frame.pack(side=tk.TOP, fill=tk.BOTH, expand=True, padx=px, pady=py)

        # Medicine Card Container
        self.card_frame = tk.Frame(
            self.stage_frame,
            bg=BG_CARD,
            bd=1,
            relief=tk.SOLID,
            highlightbackground=BORDER_COLOR,
            highlightthickness=1,
        )
        self.card_frame.pack(fill=tk.BOTH, expand=True, pady=1 if self.is_compact else 2)

        if self.is_compact:
            # Horizontal split: medicine info on left, big green Mark Taken button on right
            info_col = tk.Frame(self.card_frame, bg=BG_CARD)
            info_col.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=(8, 4), pady=4)

            self.lbl_med_badge = tk.Label(
                info_col,
                text="💊 आज की दवा",
                font=self.font_small,
                bg=PRIMARY_SOFT,
                fg=PRIMARY,
                padx=5,
                pady=1,
            )
            self.lbl_med_badge.pack(anchor="w", pady=(0, 1))

            self.lbl_med_name = tk.Label(
                info_col,
                text="लोड हो रहा है...",
                font=self.font_title,
                bg=BG_CARD,
                fg=TEXT_PRIMARY,
                anchor="w",
            )
            self.lbl_med_name.pack(anchor="w")

            self.lbl_med_meta = tk.Label(
                info_col,
                text="समय: --:-- | खुराक: --",
                font=self.font_body,
                bg=BG_CARD,
                fg=TEXT_SECONDARY,
                anchor="w",
            )
            self.lbl_med_meta.pack(anchor="w")

            self.btn_take = tk.Button(
                self.card_frame,
                text="✓ ले ली\n(Taken)",
                font=self.font_button,
                bg=ACCENT_GREEN,
                fg="#FFFFFF",
                activebackground="#047857",
                activeforeground="#FFFFFF",
                relief=tk.FLAT,
                bd=0,
                cursor="hand2",
                padx=12,
                pady=6,
                takefocus=0,
                command=self.on_take_dose_clicked,
            )
            self.btn_take.pack(side=tk.RIGHT, fill=tk.Y, padx=(4, 6), pady=6)
        else:
            # Dynamic inner widgets
            self.lbl_med_badge = tk.Label(
                self.card_frame,
                text="💊 आज की दवा (Daily Medicine)",
                font=self.font_small,
                bg=PRIMARY_SOFT,
                fg=PRIMARY,
                padx=6,
                pady=2,
            )
            self.lbl_med_badge.pack(anchor="w", padx=12, pady=(8, 2))

            self.lbl_med_name = tk.Label(
                self.card_frame,
                text="लोड हो रहा है...",
                font=self.font_title,
                bg=BG_CARD,
                fg=TEXT_PRIMARY,
                anchor="w",
            )
            self.lbl_med_name.pack(anchor="w", padx=12, pady=(0, 2))

            self.lbl_med_meta = tk.Label(
                self.card_frame,
                text="समय: --:-- | खुराक: --",
                font=self.font_body,
                bg=BG_CARD,
                fg=TEXT_SECONDARY,
                anchor="w",
            )
            self.lbl_med_meta.pack(anchor="w", padx=12, pady=(0, 4))

            # Big Touch Confirmation Button: "दवा ले ली (Taken)"
            self.btn_take = tk.Button(
                self.card_frame,
                text="✓ मैंने दवा ले ली (Mark Taken)",
                font=self.font_button,
                bg=ACCENT_GREEN,
                fg="#FFFFFF",
                activebackground="#047857",
                activeforeground="#FFFFFF",
                relief=tk.FLAT,
                bd=0,
                cursor="hand2",
                padx=16,
                pady=8,
                command=self.on_take_dose_clicked,
            )
            self.btn_take.pack(fill=tk.X, padx=12, pady=(4, 8))

    def _build_bottom_bar(self, parent: tk.Misc) -> None:
        """Bottom Action Bar (54px full, 36px compact)."""
        bar_h = 36 if self.is_compact else 54
        px = 8 if self.is_compact else 10
        py = (1, 4) if self.is_compact else (2, 8)
        b_pad_y = 3 if self.is_compact else 8
        b_pad_x = 6 if self.is_compact else 12

        self.bottom_frame = tk.Frame(parent, bg=BG_APP, height=bar_h)
        self.bottom_frame.pack(side=tk.BOTTOM, fill=tk.X, padx=px, pady=py)
        self.bottom_frame.pack_propagate(False)

        # Big Red SOS Button
        self.btn_sos = tk.Button(
            self.bottom_frame,
            text="🚨 आपातकाल (SOS)",
            font=self.font_button,
            bg=DANGER_RED,
            fg="#FFFFFF",
            activebackground="#B91C1C",
            activeforeground="#FFFFFF",
            relief=tk.FLAT,
            bd=0,
            cursor="hand2",
            padx=b_pad_x,
            pady=b_pad_y,
            takefocus=0,
            command=self.on_sos_clicked,
        )
        self.btn_sos.pack(side=tk.LEFT, fill=tk.Y, expand=True, padx=(0, 3))

        # Doctor Quick Call / Info
        self.btn_doctor = tk.Button(
            self.bottom_frame,
            text="📞 डॉक्टर (Dr. Ananya)",
            font=self.font_button,
            bg="#3B82F6",
            fg="#FFFFFF",
            activebackground="#2563EB",
            activeforeground="#FFFFFF",
            relief=tk.FLAT,
            bd=0,
            cursor="hand2",
            padx=b_pad_x,
            pady=b_pad_y,
            takefocus=0,
            command=self.on_doctor_clicked,
        )
        self.btn_doctor.pack(side=tk.LEFT, fill=tk.Y, expand=True, padx=3)

        # Talk to Aira Voice Prompt ([Enter] shortcut enabled)
        self.btn_voice = tk.Button(
            self.bottom_frame,
            text="🎤 बोलें [Enter]",
            font=self.font_button,
            bg="#4B5563",
            fg="#FFFFFF",
            activebackground="#374151",
            activeforeground="#FFFFFF",
            relief=tk.FLAT,
            bd=0,
            cursor="hand2",
            padx=b_pad_x,
            pady=b_pad_y,
            takefocus=0,
            command=self.on_voice_talk_clicked,
        )
        self.btn_voice.pack(side=tk.RIGHT, fill=tk.Y, padx=(3, 0))

    def _build_cmd_console(self, parent: tk.Misc, use_grid: bool = False) -> None:
        """Builds CMD-style live tail -f ~/aira/logs/aira-chat.log console in the bottom half."""
        self.cmd_container = tk.Frame(parent, bg="#0A0E14", bd=0)
        if use_grid:
            self.cmd_container.grid(row=1, column=0, sticky="nsew")
        else:
            self.cmd_container.pack(side=tk.TOP, fill=tk.BOTH, expand=True)

        # Header Strip (20px)
        cmd_hdr = tk.Frame(self.cmd_container, bg="#1E293B", height=20)
        cmd_hdr.pack(side=tk.TOP, fill=tk.X)
        cmd_hdr.pack_propagate(False)

        tk.Label(
            cmd_hdr,
            text="$ tail -f ~/aira/logs/aira-chat.log",
            font=self.font_cmd_bold,
            bg="#1E293B",
            fg="#22C55E",
            anchor="w",
            padx=6,
        ).pack(side=tk.LEFT)

        if self.is_split_cmd:
            self.btn_cmd_max = tk.Button(
                cmd_hdr,
                text="[MAX]",
                font=self.font_cmd_bold,
                bg="#334155",
                fg="#F8FAFC",
                activebackground="#475569",
                activeforeground="#FFFFFF",
                relief=tk.FLAT,
                bd=0,
                padx=5,
                pady=0,
                takefocus=0,
                command=self.toggle_cmd_maximize,
            )
            self.btn_cmd_max.pack(side=tk.RIGHT, padx=(2, 4), pady=1)

        tk.Button(
            cmd_hdr,
            text="[CLR]",
            font=self.font_cmd_bold,
            bg="#334155",
            fg="#CBD5E1",
            activebackground="#475569",
            activeforeground="#FFFFFF",
            relief=tk.FLAT,
            bd=0,
            padx=5,
            pady=0,
            takefocus=0,
            command=self.clear_cmd_logs,
        ).pack(side=tk.RIGHT, padx=2, pady=1)

        # Bottom Live Ticker (20px) — shows live Wi-Fi wait, dB meter, partial Vosk transcription
        self.lbl_cmd_live = tk.Label(
            self.cmd_container,
            text="> [BOOT] Starting AIRA console...",
            font=self.font_cmd_bold,
            bg="#05080C",
            fg="#22C55E",
            anchor="w",
            padx=6,
            pady=2,
        )
        self.lbl_cmd_live.pack(side=tk.BOTTOM, fill=tk.X)

        # Scrolling Monospace Log Output
        self.cmd_text = tk.Text(
            self.cmd_container,
            bg="#0A0E14",
            fg="#E2E8F0",
            font=self.font_cmd,
            bd=0,
            highlightthickness=0,
            padx=6,
            pady=3,
            wrap=tk.WORD,
            state=tk.DISABLED,
            takefocus=0,
        )
        self.cmd_text.pack(side=tk.TOP, fill=tk.BOTH, expand=True)
        self.cmd_text.tag_configure("ok", foreground="#4ADE80")
        self.cmd_text.tag_configure("warn", foreground="#FACC15")
        self.cmd_text.tag_configure("err", foreground="#F87171")
        self.cmd_text.tag_configure("user", foreground="#38BDF8")
        self.cmd_text.tag_configure("aira", foreground="#F472B6")
        self.cmd_text.tag_configure("wake", foreground="#FB923C")
        self.cmd_text.tag_configure("dim", foreground="#94A3B8")

    def toggle_cmd_maximize(self) -> None:
        """Expands the tail -f CMD log view to full 480x320 or restores 50/50 split with Elder UI."""
        if not self.ui_container or not self.cmd_container:
            return
        self.cmd_maximized = not self.cmd_maximized
        if self.cmd_maximized:
            self.ui_container.grid_remove()
            self.root.grid_rowconfigure(0, weight=0, uniform="")
            if self.btn_cmd_max:
                self.btn_cmd_max.config(text="[50/50]")
        else:
            self.root.grid_rowconfigure(0, weight=1, uniform="half")
            self.ui_container.grid(row=0, column=0, sticky="nsew")
            if self.btn_cmd_max:
                self.btn_cmd_max.config(text="[MAX]")

    def _on_close(self) -> None:
        if self._tail_proc is not None:
            try:
                self._tail_proc.terminate()
            except Exception:
                pass
            self._tail_proc = None
        self.root.destroy()

    def _start_tail_process(self) -> None:
        """Runs real `tail -n 35 -F ~/aira/logs/aira-chat.log` subprocess for zero-lag CMD streaming."""
        user = os.environ.get("USER") or os.environ.get("USERNAME") or "main"
        cmd_banner = f"{user}@Aira:~$ tail -f ~/aira/logs/aira-chat.log"
        self._tail_lines = [cmd_banner]

        tail_bin = shutil.which("tail")
        if not tail_bin or sys.platform == "win32":
            return

        try:
            os.makedirs(os.path.dirname(self.log_file), exist_ok=True)
            self._tail_proc = subprocess.Popen(
                [tail_bin, "-n", "35", "-F", self.log_file],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
            )
            self._using_live_tail = True

            def _reader() -> None:
                proc = self._tail_proc
                if not proc or not proc.stdout:
                    return
                for raw_line in proc.stdout:
                    clean = raw_line.rstrip("\r\n")
                    if clean.strip():
                        self._tail_queue.put(clean)

            threading.Thread(target=_reader, daemon=True).start()
        except Exception:
            self._using_live_tail = False

    def clear_cmd_logs(self) -> None:
        reset_console_log()
        user = os.environ.get("USER") or os.environ.get("USERNAME") or "main"
        self._tail_lines = [f"{user}@Aira:~$ tail -f ~/aira/logs/aira-chat.log"]
        self._last_cmd_snapshot = ()
        if self.cmd_text:
            self.cmd_text.config(state=tk.NORMAL)
            self.cmd_text.delete("1.0", tk.END)
            self.cmd_text.insert(tk.END, self._tail_lines[0], "ok")
            self.cmd_text.config(state=tk.DISABLED)

    @staticmethod
    def _classify_cmd_tag(line: str) -> str:
        low = line.lower()
        if line.startswith("====") or line.startswith("---"):
            return "dim"
        if "tail -f " in low:
            return "ok"
        if "you :" in low or "you:" in low or "you said" in low:
            return "user"
        if "aira:" in low or "aira :" in low or "aira reminder" in low:
            return "aira"
        if "error" in low or "failed" in low or "sos" in low or "❌" in line or "🚨" in line:
            return "err"
        if "wake" in low or "recording" in low or "button" in low or "enter" in low or "🎯" in line or "🔴" in line:
            return "wake"
        if "waiting" in low or "retry" in low or "waking" in low or "offline" in low or "⏳" in line or "⚠️" in line:
            return "warn"
        if "ready" in low or "online" in low or "connected" in low or "active" in low or "✅" in line or "🟢" in line:
            return "ok"
        return ""

    def _read_best_console_lines(self) -> List[str]:
        if self._using_live_tail:
            drained = False
            while True:
                try:
                    ln = self._tail_queue.get_nowait()
                    self._tail_lines.append(ln)
                    drained = True
                except queue.Empty:
                    break
            if drained and len(self._tail_lines) > 120:
                self._tail_lines = [self._tail_lines[0]] + self._tail_lines[-119:]
            return self._tail_lines

        user = os.environ.get("USER") or os.environ.get("USERNAME") or "main"
        header = [f"{user}@Aira:~$ tail -f ~/aira/logs/aira-chat.log"]
        if os.path.exists(self.log_file):
            try:
                with open(self.log_file, "r", encoding="utf-8", errors="replace") as fh:
                    rows = [ln.rstrip("\r\n") for ln in fh.readlines()[-120:] if ln.strip()]
                    if rows:
                        return header + rows
            except Exception:
                pass
        lines = read_console_tail(120)
        if lines:
            return header + lines
        return header + ["[BOOT] Waiting for ~/aira/logs/aira-chat.log..."]

    def _poll_console_logs(self) -> None:
        """Refreshes CMD log scrollback and real-time voice transcription ticker."""
        try:
            lines = self._read_best_console_lines()
            snapshot = tuple(lines)
            if self.cmd_text and snapshot != self._last_cmd_snapshot:
                self._last_cmd_snapshot = snapshot
                self.cmd_text.config(state=tk.NORMAL)
                self.cmd_text.delete("1.0", tk.END)
                for idx, ln in enumerate(lines):
                    tag = self._classify_cmd_tag(ln)
                    suffix = "\n" if idx < len(lines) - 1 else ""
                    if tag:
                        self.cmd_text.insert(tk.END, ln + suffix, tag)
                    else:
                        self.cmd_text.insert(tk.END, ln + suffix)
                self.cmd_text.see(tk.END)
                self.cmd_text.config(state=tk.DISABLED)

            live = get_live_status()
            if live and live != self._last_live_status and self.lbl_cmd_live:
                self._last_live_status = live
                color = "#FB923C" if live.startswith("REC") else ("#FACC15" if "Waiting" in live or "Waking" in live else "#22C55E")
                self.lbl_cmd_live.config(text=f"> {live}", fg=color)
        except Exception:
            pass
        self.root.after(120, self._poll_console_logs)

    def _tick_clock(self) -> None:
        """Updates live clock every second and syncs live voice-recording button state."""
        now = datetime.datetime.now()
        time_str = now.strftime("%I:%M %p")
        self.lbl_clock.config(text=time_str)
        if is_recording_active():
            self.btn_voice.config(text="⏹️ भेजें [Enter]", bg=PRIMARY)
        else:
            self.btn_voice.config(text="🎤 बोलें [Enter]", bg="#4B5563")
        self.root.after(400, self._tick_clock)

    def _start_sync_thread(self) -> None:
        """Starts real-time SSE push stream + 2s fallback polling thread."""
        if self.api_client:
            self.api_client.start_live_stream(on_event=lambda evt: self.root.after(0, self._refresh_from_client))

        def sync_loop():
            while True:
                self._sync_data()
                time.sleep(2.0)

        t = threading.Thread(target=sync_loop, daemon=True)
        t.start()

    def _refresh_from_client(self) -> None:
        """Applies latest cached state from AiraApiClient immediately onto UI."""
        if not self.api_client:
            return
        self.elder_name = self.api_client.get_preferred_name()
        self.language = self.api_client.get_language()
        self.current_doses = list(self.api_client.doses_cache)
        self.sos_active = bool(self.api_client.active_sos and self.api_client.active_sos.get("status") == "active")
        self.is_online = self.api_client.is_online
        self._update_ui_state()

    def _sync_data(self) -> None:
        """Fetches profile, doses, contacts, and active SOS from the backend."""
        if not self.api_client:
            # Standalone demo data mode
            self.is_online = True
            self.elder_name = "Dadaji"
            self.current_doses = [
                {
                    "id": "demo-1",
                    "medicine_name": "Amlodipine 5mg (बीपी की दवा)",
                    "dose_label": "1 गोली (नाश्ते के बाद)",
                    "scheduled_time": "08:00 AM",
                    "status": "scheduled",
                },
                {
                    "id": "demo-2",
                    "medicine_name": "Metformin 500mg (शुगर)",
                    "dose_label": "1 गोली (दोपहर खाने के बाद)",
                    "scheduled_time": "01:30 PM",
                    "status": "scheduled",
                },
            ]
            self.root.after(0, self._update_ui_state)
            return

        try:
            self.api_client.sync_all()
            self.root.after(0, self._refresh_from_client)
        except Exception:
            self.is_online = False
            self.root.after(0, self._update_ui_state)

    def _update_ui_state(self) -> None:
        """Refreshes the Tkinter widgets on the main thread."""
        # Update greeting, connection dot, SOS button & Doctor label in real time
        hello = "Hello" if self.language == "en" else "नमस्ते"
        self.lbl_greeting.config(text=f"🌸 {hello}, {self.elder_name}")
        self.lbl_status_dot.config(fg="#10B981" if self.is_online else "#EF4444")

        if self.sos_active:
            self.btn_sos.config(text="⚠️ SOS चालू है (Active)", bg="#991B1B")
        else:
            self.btn_sos.config(text="🚨 SOS" if self.language == "en" else "🚨 आपातकाल (SOS)", bg=DANGER_RED)

        doc = self.api_client.doctor_contact if self.api_client else None
        doc_short = (doc.get("full_name") or "Doctor").split("•")[0].strip() if doc else "Dr. Ananya"
        if len(doc_short) > 15:
            doc_short = doc_short[:14] + "…"
        self.btn_doctor.config(text=f"📞 {doc_short}")

        # Dose progress & next scheduled dose
        total_cnt = len(self.current_doses)
        taken_cnt = sum(1 for d in self.current_doses if d.get("status") == "taken")
        scheduled = [d for d in self.current_doses if d.get("status") == "scheduled"]

        if scheduled:
            dose = scheduled[0]
            med_name = dose.get("medicine_name", "दवा")
            dose_label = dose.get("dose_label", "1 Dose")
            sched_time = dose.get("scheduled_time", "--:--")[:5]
            inst = dose.get("instructions") or ("Take on time" if self.language == "en" else "समय पर लें")

            self.lbl_med_badge.config(
                text=f"⏰ {sched_time} • ✅ {taken_cnt}/{total_cnt}",
                bg=PRIMARY_SOFT,
                fg=PRIMARY,
            )
            self.lbl_med_name.config(text=med_name)
            self.lbl_med_meta.config(text=f"{dose_label} • {inst}")
            self.btn_take.config(
                text="✓ Mark Taken" if self.language == "en" else "✓ मैंने यह दवा ले ली (Mark Taken)",
                state=tk.NORMAL,
                bg=ACCENT_GREEN,
            )
        else:
            # All done for today!
            self.lbl_med_badge.config(
                text=f"🎉 All Done! ({taken_cnt}/{total_cnt})" if self.language == "en" else f"🎉 शाबाश! ({taken_cnt}/{total_cnt} पूरी)",
                bg=ACCENT_GREEN_SOFT,
                fg=ACCENT_GREEN,
            )
            self.lbl_med_name.config(
                text="All medicines taken for today!" if self.language == "en" else "आज की सभी दवाएं पूरी हो गई हैं!"
            )
            self.lbl_med_meta.config(
                text="You are safe and healthy. Rest well." if self.language == "en" else "आप स्वस्थ और सुरक्षित हैं। आराम करें।"
            )
            self.btn_take.config(
                text="✓ All Completed" if self.language == "en" else "✓ सब दवाएं ले ली गईं",
                state=tk.DISABLED,
                bg="#9CA3AF",
            )

    def on_take_dose_clicked(self) -> None:
        """Called when elder taps the big Take Dose button."""
        scheduled = [d for d in self.current_doses if d.get("status") == "scheduled"]
        if not scheduled:
            return

        target_dose = scheduled[0]
        dose_id = target_dose.get("id")

        # Visual feedback: update button text
        self.btn_take.config(text="⏳ दर्ज़ किया जा रहा है...", state=tk.DISABLED)

        def worker():
            success = False
            if self.api_client and dose_id:
                success = self.api_client.mark_dose_taken(dose_id)
            else:
                target_dose["status"] = "taken"
                success = True

            # Play audible confirmation on Mivi Play / speaker
            if self.enable_audio and speak:
                speak(f"शाबाश {self.elder_name}! आपकी दवा दर्ज़ कर ली गई है।", voice_key="swara")

            self._sync_data()

        threading.Thread(target=worker, daemon=True).start()

    def on_sos_clicked(self) -> None:
        """Emergency SOS Button."""
        if not self.sos_active:
            self.sos_active = True
            self.btn_sos.config(text="⚠️ SOS चालू है (Siren Active)", bg="#991B1B")

            def sos_worker():
                if self.api_client:
                    self.api_client.trigger_sos(source="35inch_screen")
                if self.enable_audio and speak:
                    speak("आपातकाल सायरन चालू है! परिवार और डॉक्टर को संदेश भेज दिया गया है।", voice_key="swara")

            threading.Thread(target=sos_worker, daemon=True).start()
        else:
            self.sos_active = False
            self.btn_sos.config(text="🚨 आपातकाल (SOS)", bg=DANGER_RED)

    def on_doctor_clicked(self) -> None:
        """Shows doctor contact card popup."""
        doc = self.api_client.get_doctor_details() if self.api_client else None
        doc_name = doc.get("full_name", "डॉ. अनन्या शर्मा (Cardiologist)") if doc else "डॉ. अनन्या शर्मा (Cardiologist)"
        doc_phone = doc.get("phone_e164", "+91 98765 43210") if doc else "+91 98765 43210"
        doc_notes = doc.get("notes") or "क्लिनिक: अपोलो केयर, नई दिल्ली" if doc else "क्लिनिक: अपोलो केयर, नई दिल्ली"

        popup = tk.Toplevel(self.root)
        popup.title("Doctor Contact")
        popup.geometry("380x220+50+50")
        popup.configure(bg=BG_CARD)
        popup.transient(self.root)

        tk.Label(
            popup,
            text="👨‍⚕️ मुख्य डॉक्टर (Primary Doctor)",
            font=self.font_header,
            bg=BG_CARD,
            fg=PRIMARY,
        ).pack(pady=(12, 4))

        tk.Label(
            popup,
            text=doc_name,
            font=self.font_title,
            bg=BG_CARD,
            fg=TEXT_PRIMARY,
        ).pack()

        tk.Label(
            popup,
            text=f"फ़ोन नंबर: {doc_phone}\n{doc_notes}",
            font=self.font_body,
            bg=BG_CARD,
            fg=TEXT_SECONDARY,
        ).pack(pady=6)

        btn_close = tk.Button(
            popup,
            text="बंद करें (Close)",
            font=self.font_button,
            bg=PRIMARY,
            fg="#FFFFFF",
            relief=tk.FLAT,
            padx=12,
            pady=4,
            command=popup.destroy,
        )
        btn_close.pack(pady=10)

    def _on_enter_key(self, event=None):
        """Handles [Enter] / [Space] key to start speaking or finish answering."""
        if event and getattr(event, "widget", None):
            try:
                if event.widget.winfo_toplevel() is not self.root:
                    return None
            except Exception:
                pass
        self.on_voice_talk_clicked()
        return "break"

    def on_voice_talk_clicked(self) -> None:
        """
        Toggles background voice daemon (aira_chat.py):
          - If idle: wakes AIRA immediately to start listening.
          - If currently recording: finishes recording & submits to AI for answer.
        """
        if is_recording_active():
            signal_touch_stop()
            self.btn_voice.config(text="⏳ सोच रही हूँ...", bg="#047857")
        else:
            signal_touch_wake()
            self.btn_voice.config(text="⏹️ भेजें [Enter]", bg=PRIMARY)


def main() -> None:
    load_aira_env()
    parser = argparse.ArgumentParser(description="AIRA 3.5-inch Touchscreen Companion (480x320)")
    parser.add_argument("--api-url", default=os.environ.get("AIRA_API_URL", DEFAULT_API_URL), help="AIRA API backend URL")
    parser.add_argument("--access-code", default=os.environ.get("AIRA_ACCESS_CODE", "AIRA-7K3Q"), help="Elder access code")
    parser.add_argument("--pin", default=os.environ.get("AIRA_PIN", "1234"), help="Elder 4-digit PIN")
    parser.add_argument("--fullscreen", action="store_true", help="Launch in fullscreen mode (for 3.5-inch Pi LCD)")
    parser.add_argument("--half-screen", action="store_true", help="Launch in half-screen mode (half of 3.5-inch 480x320 LCD)")
    parser.add_argument("--half-pos", default="top", choices=["top", "bottom", "left", "right"], help="Half-screen dock position (default: top)")
    parser.add_argument("--split-cmd", action="store_true", help="50/50 split 3.5-inch screen: top half AIRA UI + bottom half live tail -f log CMD")
    parser.add_argument("--cmd-half", action="store_true", help="Standalone bottom half CMD live log & transcription window only")
    parser.add_argument("--log-file", default=os.path.expanduser("~/aira/logs/aira-chat.log"), help="Log file to tail in --split-cmd / --cmd-half mode")
    parser.add_argument("--no-audio", action="store_true", help="Disable voice speech feedback")
    args = parser.parse_args()

    client = None
    if AiraApiClient and not args.cmd_half:
        client = AiraApiClient(base_url=args.api_url, access_code=args.access_code, pin=args.pin)

    root = tk.Tk()
    app = AiraScreenApp(
        root=root,
        api_client=client,
        fullscreen=args.fullscreen,
        half_screen=args.half_screen,
        half_pos=args.half_pos,
        split_cmd=args.split_cmd,
        cmd_only=args.cmd_half,
        log_file=args.log_file,
        enable_audio=not args.no_audio,
    )
    root.mainloop()


if __name__ == "__main__":
    main()
