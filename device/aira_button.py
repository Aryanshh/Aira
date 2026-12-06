#!/usr/bin/env python3
"""
AIRA 2-Wire Hardware Push-Button Controller (Raspberry Pi 3B+ / Bookworm & Bullseye)

Wiring (2 wires ONLY, zero external resistor needed — uses internal pull-up):
  • Wire 1 -> BCM GPIO 26 (Physical Pin 37) [or any GPIO via AIRA_BUTTON_GPIO]
  • Wire 2 -> GND         (Physical Pin 39)

Pins 37 & 39 sit side-by-side at the end of the 40-pin header and remain
completely uncovered when a 26-pin 3.5" SPI TFT screen (Pins 1–26) is mounted.

Supports both interaction styles automatically:
  1. Quick Tap  -> Wakes AIRA to listen (or taps again to finish speaking early)
  2. Press-Hold -> Keeps listening while held down, answers immediately on release
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import threading
import time
from typing import Optional

DEFAULT_BUTTON_GPIO = 26
DEFAULT_SOS_GPIO = 5

BCM_TO_PHYSICAL = {
    2: 3, 3: 5, 4: 7, 17: 11, 27: 13, 22: 15, 10: 19, 9: 21, 11: 23,
    5: 29, 6: 31, 13: 33, 19: 35, 26: 37,
    14: 8, 15: 10, 18: 12, 23: 16, 24: 18, 25: 22, 8: 24, 7: 26,
    12: 32, 16: 36, 20: 38, 21: 40,
}


def gpio_to_physical_pin(bcm_pin: int) -> Optional[int]:
    return BCM_TO_PHYSICAL.get(bcm_pin)


def parse_button_gpio(raw: str | int | None, default: int = DEFAULT_BUTTON_GPIO) -> Optional[int]:
    """Parses GPIO pin setting from CLI/env; returns None when explicitly disabled."""
    if raw is None:
        return default
    if isinstance(raw, int):
        return raw if raw > 0 else None
    val = str(raw).strip().lower()
    if val in ("", "auto", "default"):
        return default
    if val in ("0", "none", "off", "false", "disabled", "-1"):
        return None
    try:
        num = int(val)
        return num if num > 0 else None
    except ValueError:
        return default


class PushButtonWatcher:
    """
    Non-blocking debounced watcher for a 2-wire momentary push button connected
    between a BCM GPIO pin and GND (active LOW with internal pull-up enabled).

    Tries backends cleanly in priority order:
      1. gpiozero (recommended; works on Pi OS Bookworm & Bullseye)
      2. lgpio    (native Bookworm C library)
      3. RPi.GPIO (legacy Bullseye)
      4. pinctrl / raspi-gpio CLI polling fallback (works inside isolated venvs)
    """

    def __init__(
        self,
        gpio_pin: Optional[int] = DEFAULT_BUTTON_GPIO,
        debounce_sec: float = 0.06,
        poll_interval_sec: float = 0.03,
    ) -> None:
        self.gpio_pin = gpio_pin
        self.physical_pin = gpio_to_physical_pin(gpio_pin) if gpio_pin else None
        self.debounce_sec = max(0.02, float(debounce_sec))
        self.poll_interval_sec = max(0.015, float(poll_interval_sec))

        self.enabled = False
        self.backend = "disabled"

        self._lock = threading.Lock()
        self._pressed = False
        self._press_event = False
        self._release_event = False
        self._last_edge_at = 0.0
        self._press_started_at = 0.0

        self._running = False
        self._thread: Optional[threading.Thread] = None

        # Backend handles
        self._gz_button = None
        self._lgpio_mod = None
        self._lgpio_handle = None
        self._rpi_gpio = None
        self._cli_tool: Optional[str] = None

    def start(self) -> bool:
        """Initializes GPIO pull-up and background listener. Safe no-op on non-Linux."""
        if self.gpio_pin is None:
            self.backend = "disabled"
            self.enabled = False
            return False

        if sys.platform != "linux":
            self.backend = f"unavailable ({sys.platform})"
            self.enabled = False
            return False

        # Try 1: gpiozero
        if self._try_init_gpiozero():
            self.enabled = True
            return True

        # Try 2: lgpio
        if self._try_init_lgpio():
            self.enabled = True
            self._start_poller(self._read_lgpio)
            return True

        # Try 3: RPi.GPIO
        if self._try_init_rpi_gpio():
            self.enabled = True
            self._start_poller(self._read_rpi_gpio)
            return True

        # Try 4: pinctrl (Pi OS Bookworm) or raspi-gpio (Bullseye)
        if self._try_init_cli_tool():
            self.enabled = True
            self._start_poller(self._read_cli_tool)
            return True

        self.backend = "no GPIO backend found"
        self.enabled = False
        return False

    def stop(self) -> None:
        """Stops background listener and releases GPIO resources."""
        self._running = False
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=0.8)
        self._thread = None

        if self._gz_button is not None:
            try:
                self._gz_button.close()
            except Exception:
                pass
            self._gz_button = None

        if self._lgpio_mod is not None and self._lgpio_handle is not None:
            try:
                self._lgpio_mod.gpiochip_close(self._lgpio_handle)
            except Exception:
                pass
            self._lgpio_handle = None

        if self._rpi_gpio is not None and self.gpio_pin is not None:
            try:
                self._rpi_gpio.cleanup(self.gpio_pin)
            except Exception:
                pass
            self._rpi_gpio = None

        self.enabled = False

    def is_pressed(self) -> bool:
        with self._lock:
            return self._pressed

    def press_duration(self) -> float:
        with self._lock:
            if not self._pressed or self._press_started_at <= 0:
                return 0.0
            return max(0.0, time.monotonic() - self._press_started_at)

    def consume_press(self) -> bool:
        with self._lock:
            if self._press_event:
                self._press_event = False
                return True
            return False

    def consume_release(self) -> bool:
        with self._lock:
            if self._release_event:
                self._release_event = False
                return True
            return False

    def clear_events(self) -> None:
        with self._lock:
            self._press_event = False
            self._release_event = False

    def _record_transition(self, now_pressed: bool, skip_debounce: bool = False) -> None:
        now = time.monotonic()
        with self._lock:
            if now_pressed == self._pressed:
                return
            if not skip_debounce and (now - self._last_edge_at < self.debounce_sec):
                return
            self._last_edge_at = now
            self._pressed = now_pressed
            if now_pressed:
                self._press_started_at = now
                self._press_event = True
            else:
                self._release_event = True

    def _start_poller(self, reader_fn) -> None:
        self._running = True

        def _loop():
            while self._running:
                try:
                    raw_pressed = bool(reader_fn())
                    self._record_transition(raw_pressed)
                except Exception:
                    pass
                time.sleep(self.poll_interval_sec)

        self._thread = threading.Thread(target=_loop, daemon=True)
        self._thread.start()

    # --- Backend initializers ---

    def _try_init_gpiozero(self) -> bool:
        try:
            from gpiozero import Button  # type: ignore

            btn = Button(self.gpio_pin, pull_up=True, bounce_time=self.debounce_sec)
            btn.when_pressed = lambda: self._record_transition(True, skip_debounce=True)
            btn.when_released = lambda: self._record_transition(False, skip_debounce=True)
            self._gz_button = btn
            self._pressed = bool(btn.is_pressed)
            self.backend = f"gpiozero (GPIO {self.gpio_pin})"
            return True
        except Exception:
            return False

    def _try_init_lgpio(self) -> bool:
        try:
            import lgpio  # type: ignore

            for chip in (0, 4):
                try:
                    h = lgpio.gpiochip_open(chip)
                    flags = getattr(lgpio, "SET_PULL_UP", 0)
                    lgpio.gpio_claim_input(h, self.gpio_pin, flags)
                    self._lgpio_mod = lgpio
                    self._lgpio_handle = h
                    self.backend = f"lgpio chip{chip} (GPIO {self.gpio_pin})"
                    return True
                except Exception:
                    continue
        except Exception:
            pass
        return False

    def _read_lgpio(self) -> bool:
        val = self._lgpio_mod.gpio_read(self._lgpio_handle, self.gpio_pin)
        return val == 0

    def _try_init_rpi_gpio(self) -> bool:
        try:
            import RPi.GPIO as GPIO  # type: ignore

            GPIO.setwarnings(False)
            GPIO.setmode(GPIO.BCM)
            GPIO.setup(self.gpio_pin, GPIO.IN, pull_up_down=GPIO.PUD_UP)
            self._rpi_gpio = GPIO
            self.backend = f"RPi.GPIO (GPIO {self.gpio_pin})"
            return True
        except Exception:
            return False

    def _read_rpi_gpio(self) -> bool:
        return self._rpi_gpio.input(self.gpio_pin) == self._rpi_gpio.LOW

    def _try_init_cli_tool(self) -> bool:
        if shutil.which("pinctrl"):
            try:
                subprocess.run(
                    ["pinctrl", "set", str(self.gpio_pin), "ip", "pu"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=True,
                    timeout=2.0,
                )
                self._cli_tool = "pinctrl"
                self.backend = f"pinctrl (GPIO {self.gpio_pin})"
                return True
            except Exception:
                pass

        if shutil.which("raspi-gpio"):
            try:
                subprocess.run(
                    ["raspi-gpio", "set", str(self.gpio_pin), "ip", "pu"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=True,
                    timeout=2.0,
                )
                self._cli_tool = "raspi-gpio"
                self.backend = f"raspi-gpio (GPIO {self.gpio_pin})"
                return True
            except Exception:
                pass

        return False

    def _read_cli_tool(self) -> bool:
        if self._cli_tool == "pinctrl":
            proc = subprocess.run(
                ["pinctrl", "get", str(self.gpio_pin)],
                capture_output=True,
                text=True,
                timeout=1.0,
            )
            return "| lo" in proc.stdout.lower()
        if self._cli_tool == "raspi-gpio":
            proc = subprocess.run(
                ["raspi-gpio", "get", str(self.gpio_pin)],
                capture_output=True,
                text=True,
                timeout=1.0,
            )
            return "level=0" in proc.stdout.lower()
        return False


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser(description="AIRA 2-Wire Push Button & SOS Button Hardware Test")
    parser.add_argument(
        "--gpio",
        default=os.environ.get("AIRA_BUTTON_GPIO", str(DEFAULT_BUTTON_GPIO)),
        help=f"Talk Button BCM GPIO pin (default: {DEFAULT_BUTTON_GPIO} -> Physical Pin 37)",
    )
    parser.add_argument(
        "--sos-gpio",
        default=os.environ.get("AIRA_SOS_GPIO", str(DEFAULT_SOS_GPIO)),
        help=f"SOS Button BCM GPIO pin (default: {DEFAULT_SOS_GPIO} -> Physical Pin 29)",
    )
    args = parser.parse_args()

    talk_pin = parse_button_gpio(args.gpio, default=DEFAULT_BUTTON_GPIO)
    sos_pin = parse_button_gpio(args.sos_gpio, default=DEFAULT_SOS_GPIO)

    talk_watcher = PushButtonWatcher(gpio_pin=talk_pin)
    sos_watcher = PushButtonWatcher(gpio_pin=sos_pin)
    talk_ok = talk_watcher.start()
    sos_ok = sos_watcher.start()

    print("=================================================================")
    print("🔘 AIRA 2-Wire Hardware Buttons Test")
    print(f"   Talk Button : BCM GPIO {talk_pin} (Pin {talk_watcher.physical_pin or '?'}) + GND (Pin 39) -> {'ACTIVE' if talk_ok else 'INACTIVE'} [{talk_watcher.backend}]")
    print(f"   SOS Button  : BCM GPIO {sos_pin} (Pin {sos_watcher.physical_pin or '?'}) + GND (Pin 30) -> {'ACTIVE' if sos_ok else 'INACTIVE'} [{sos_watcher.backend}]")
    print("=================================================================")
    if not talk_ok and not sos_ok:
        print("⚠️ No active Raspberry Pi GPIO backend detected here.")
        return

    print("👉 Press your Talk switch or SOS switch now (Ctrl+C to exit)...\n")
    try:
        while True:
            if talk_ok:
                if talk_watcher.consume_press():
                    print("🟢 [TALK PRESSED]   Switch closed -> AIRA starts listening!")
                if talk_watcher.consume_release():
                    print("🔵 [TALK RELEASED]  Switch opened")
            if sos_ok:
                if sos_watcher.consume_press():
                    print("🚨 [SOS PRESSED]    Emergency SOS switch triggered!")
                if sos_watcher.consume_release():
                    print("🟠 [SOS RELEASED]   SOS switch opened")
            time.sleep(0.03)
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        talk_watcher.stop()
        sos_watcher.stop()


if __name__ == "__main__":
    main()
