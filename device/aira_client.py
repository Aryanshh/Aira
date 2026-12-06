#!/usr/bin/env python3
"""
AIRA Webapp Synchronization Client (Raspberry Pi to FastAPI Backend)
Synchronizes:
  - Elder Profile & Credentials (Access Code: AIRA-7K3Q, PIN: 1234)
  - Today's Scheduled Medicines & Timings (/api/v1/elders/me/doses)
  - Dose Confirmation / Mark Taken (/api/v1/doses/{dose_id}/take)
  - Doctor & Emergency Contacts (/api/v1/elders/me/contacts)
  - Doctor Connect & Outbound Calling (/api/v1/elders/{elder_id}/contacts/{contact_id}/call)
  - Safety-Critical Emergency SOS (/api/v1/elders/me/sos)
  - Offline Resilience: Local JSON caching if backend is temporarily unreachable.
"""

from __future__ import annotations

import datetime
import json
import os
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Dict, List, Optional


DEFAULT_API_URL = "https://aira-api-xszs.onrender.com"
_TMP_DIR = "/tmp" if sys.platform != "win32" else os.environ.get("TEMP", ".")
CACHE_FILE = os.path.join(_TMP_DIR, "aira_sync_cache.json")
TOUCH_WAKE_FILE = os.path.join(_TMP_DIR, "aira_touch_wake")
TOUCH_STOP_FILE = os.path.join(_TMP_DIR, "aira_touch_stop")
RECORDING_FLAG_FILE = os.path.join(_TMP_DIR, "aira_is_recording")
CONSOLE_LOG_FILE = os.path.join(_TMP_DIR, "aira_console.log")
LIVE_STATUS_FILE = os.path.join(_TMP_DIR, "aira_live_status.txt")


def load_aira_env() -> List[str]:
    """
    Loads KEY=VALUE pairs from device/.env, ~/aira/.env, and repo root .env
    without overwriting existing environment variables.
    """
    device_dir = os.path.dirname(os.path.abspath(__file__))
    repo_root = os.path.dirname(device_dir)
    candidates = [
        os.path.join(device_dir, ".env"),
        os.path.expanduser("~/aira/.env"),
        os.path.join(repo_root, ".env"),
    ]
    loaded: List[str] = []
    for env_path in candidates:
        if not os.path.isfile(env_path):
            continue
        try:
            with open(env_path, "r", encoding="utf-8") as fh:
                for raw_line in fh:
                    line = raw_line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    key, val = line.split("=", 1)
                    key = key.strip()
                    if key.startswith("export "):
                        key = key[7:].strip()
                    val = val.strip()
                    if len(val) >= 2 and ((val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")):
                        val = val[1:-1]
                    if key and key not in os.environ:
                        os.environ[key] = val
            loaded.append(env_path)
        except Exception:
            continue
    return loaded


def wait_for_internet_and_backend(
    api_url: str | None = None,
    max_wait_sec: int = 90,
    check_interval: float = 3.0,
) -> bool:
    """
    Waits until Wi-Fi/internet is reachable and wakes the backend (e.g. Render free tier).
    Returns True if backend responds healthy within max_wait_sec, False otherwise.
    """
    load_aira_env()
    target = (api_url or os.environ.get("AIRA_API_URL") or DEFAULT_API_URL).rstrip("/")
    parsed = urllib.parse.urlparse(target)
    is_local = parsed.hostname in ("localhost", "127.0.0.1", "0.0.0.0")
    health_url = f"{target}/health"

    deadline = time.time() + max_wait_sec
    internet_ok = is_local

    print(f"🌐 Checking connectivity ({target})...")
    set_live_status(f"[NET] Checking connectivity ({target})...")
    while time.time() < deadline:
        if not internet_ok:
            try:
                sock = socket.create_connection(("8.8.8.8", 53), timeout=2.5)
                sock.close()
                internet_ok = True
                print("✅ Internet connection active! Waking AIRA backend...")
                set_live_status("[NET] Wi-Fi connected! Waking AIRA backend...")
            except OSError:
                remaining = max(0, int(deadline - time.time()))
                msg = f"⏳ Waiting for Wi-Fi / internet... ({remaining}s left)"
                print(msg)
                set_live_status(msg)
                time.sleep(check_interval)
                continue

        try:
            req = urllib.request.Request(health_url, method="GET")
            req_timeout = min(20, max(5, int(deadline - time.time())))
            with urllib.request.urlopen(req, timeout=req_timeout) as resp:
                if 200 <= resp.status < 300:
                    print(f"🟢 AIRA Backend is online and ready ({target})!")
                    set_live_status("[API] AIRA Cloud online and ready!")
                    return True
        except urllib.error.HTTPError as err:
            remaining = max(0, int(deadline - time.time()))
            if err.code == 404:
                msg = f"⚠️ HTTP 404 at {health_url} — update AIRA_API_URL in device/.env ({remaining}s left)"
            else:
                msg = f"⏳ Backend HTTP {err.code}, retrying... ({remaining}s left)"
            print(msg)
            set_live_status(msg)
            time.sleep(check_interval)
        except Exception:
            remaining = max(0, int(deadline - time.time()))
            msg = f"⏳ Backend waking up or unreachable, retrying... ({remaining}s left)"
            print(msg)
            set_live_status(msg)
            time.sleep(check_interval)

    print("⚠️ Network/backend wait timed out; continuing with offline cache fallback.")
    set_live_status("[NET] Offline cache mode active")
    return False


def _write_flag(flag_path: str) -> None:
    try:
        with open(flag_path, "w", encoding="utf-8") as fh:
            fh.write(str(time.time()))
    except Exception:
        pass


def _consume_flag(flag_path: str) -> bool:
    if not os.path.exists(flag_path):
        return False
    try:
        os.remove(flag_path)
    except OSError:
        pass
    return True


def signal_touch_wake() -> None:
    """Signals the voice daemon (via temp flag file) to wake up and listen immediately."""
    _write_flag(TOUCH_WAKE_FILE)


def consume_touch_wake() -> bool:
    """Checks and clears a pending touchscreen / Enter wake request."""
    return _consume_flag(TOUCH_WAKE_FILE)


def signal_touch_stop() -> None:
    """Signals the active voice recording loop to finish speaking and answer immediately."""
    _write_flag(TOUCH_STOP_FILE)


def consume_touch_stop() -> bool:
    """Checks and clears a pending stop-recording signal."""
    return _consume_flag(TOUCH_STOP_FILE)


def set_recording_state(active: bool) -> None:
    """Tracks whether aira_chat.py is currently recording audio for 3.5-inch screen Enter-toggle sync."""
    if active:
        _write_flag(RECORDING_FLAG_FILE)
    else:
        _consume_flag(RECORDING_FLAG_FILE)


def is_recording_active() -> bool:
    """Returns True if aira_chat.py is actively recording user speech."""
    return os.path.exists(RECORDING_FLAG_FILE)


_console_log_lock = threading.Lock()


def reset_console_log(header: str | None = None) -> None:
    """Clears the live 3.5-inch CMD log buffer for a clean boot/run view."""
    with _console_log_lock:
        try:
            with open(CONSOLE_LOG_FILE, "w", encoding="utf-8") as fh:
                if header:
                    fh.write(header.rstrip("\n") + "\n")
        except Exception:
            pass


def append_console_log(line: str, max_lines: int = 350) -> None:
    """Appends one clean log line to CONSOLE_LOG_FILE and trims old history."""
    cleaned = line.rstrip("\r\n")
    if not cleaned:
        return
    with _console_log_lock:
        try:
            with open(CONSOLE_LOG_FILE, "a", encoding="utf-8") as fh:
                fh.write(cleaned + "\n")
            if os.path.getsize(CONSOLE_LOG_FILE) > 48 * 1024:
                with open(CONSOLE_LOG_FILE, "r", encoding="utf-8", errors="replace") as fh:
                    lines = fh.readlines()
                if len(lines) > max_lines:
                    with open(CONSOLE_LOG_FILE, "w", encoding="utf-8") as fh:
                        fh.writelines(lines[-max_lines:])
        except Exception:
            pass


def set_live_status(text: str) -> None:
    """Publishes single-line real-time mic meter / partial transcript for CMD ticker."""
    try:
        tmp_path = f"{LIVE_STATUS_FILE}.tmp"
        with open(tmp_path, "w", encoding="utf-8") as fh:
            fh.write(text.strip())
        os.replace(tmp_path, LIVE_STATUS_FILE)
    except Exception:
        pass


def get_live_status() -> str:
    """Reads the latest real-time mic meter / partial transcript line."""
    try:
        if os.path.exists(LIVE_STATUS_FILE):
            with open(LIVE_STATUS_FILE, "r", encoding="utf-8", errors="replace") as fh:
                return fh.read().strip()
    except Exception:
        pass
    return ""


def read_console_tail(max_lines: int = 120) -> List[str]:
    """Reads the most recent log lines from CONSOLE_LOG_FILE."""
    try:
        if os.path.exists(CONSOLE_LOG_FILE):
            with open(CONSOLE_LOG_FILE, "r", encoding="utf-8", errors="replace") as fh:
                lines = [ln.rstrip("\r\n") for ln in fh.readlines() if ln.strip()]
                return lines[-max_lines:]
    except Exception:
        pass
    return []


class AiraApiClient:
    """
    Communicates with the AIRA FastAPI backend to keep hardware & AI
    in real-time sync with the caregiver/family web application.
    """

    def __init__(
        self,
        base_url: str | None = None,
        access_code: str | None = None,
        pin: str | None = None,
        device_label: str = "AIRA Raspberry Pi Hardware",
    ) -> None:
        load_aira_env()
        # Default to environment variable or Render cloud URL
        self.base_url = (base_url or os.environ.get("AIRA_API_URL") or DEFAULT_API_URL).rstrip("/")
        self.access_code = (access_code or os.environ.get("AIRA_ACCESS_CODE") or "AIRA-7K3Q").strip().upper()
        self.pin = (pin or os.environ.get("AIRA_PIN") or "1234").strip()
        self.device_label = device_label

        self.token: Optional[str] = None
        self.elder_id: Optional[str] = None
        self.profile: Dict[str, Any] = {}
        self.doses_cache: List[Dict[str, Any]] = []
        self.medicines_cache: List[Dict[str, Any]] = []
        self.contacts_cache: List[Dict[str, Any]] = []
        self.doctor_contact: Optional[Dict[str, Any]] = None
        self.active_sos: Optional[Dict[str, Any]] = None
        self.is_online = False
        self.last_sync_at: float = 0.0
        self._sync_lock = threading.RLock()
        self._cache_lock = threading.Lock()
        self._stream_thread: Optional[threading.Thread] = None
        self._stream_running = False
        self._stream_callbacks: List[Callable[[Dict[str, Any]], None]] = []

        # Load any previous offline cache on startup
        self._load_cache()

    def _load_cache(self) -> None:
        """Loads cached data from disk if available."""
        if os.path.exists(CACHE_FILE):
            try:
                with open(CACHE_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    self.profile = data.get("profile", {})
                    self.elder_id = self.profile.get("id")
                    self.doses_cache = data.get("doses", [])
                    self.medicines_cache = data.get("medicines", [])
                    self.contacts_cache = data.get("contacts", [])
                    self._update_doctor_from_contacts()
            except Exception:
                pass

    def _save_cache(self) -> None:
        """Saves current state atomically to disk cache for offline resilience."""
        with self._cache_lock:
            try:
                tmp_path = f"{CACHE_FILE}.tmp"
                with open(tmp_path, "w", encoding="utf-8") as f:
                    json.dump(
                        {
                            "profile": self.profile,
                            "doses": self.doses_cache,
                            "medicines": self.medicines_cache,
                            "contacts": self.contacts_cache,
                            "updated_at": datetime.datetime.now().isoformat(),
                        },
                        f,
                        ensure_ascii=False,
                        indent=2,
                    )
                os.replace(tmp_path, CACHE_FILE)
            except Exception:
                pass

    def _make_request(
        self,
        endpoint: str,
        method: str = "GET",
        payload: Optional[Dict[str, Any]] = None,
        auth_required: bool = True,
        timeout: float = 8.0,
    ) -> Optional[Any]:
        """HTTP helper using standard library urllib."""
        url = f"{self.base_url}{endpoint}"
        headers = {"Content-Type": "application/json"}
        if auth_required and self.token:
            headers["Authorization"] = f"Bearer {self.token}"

        data_bytes = json.dumps(payload).encode("utf-8") if payload is not None else None
        req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)

        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                self.is_online = True
                content = resp.read().decode("utf-8")
                return json.loads(content) if content else {}
        except urllib.error.HTTPError as e:
            if e.code == 401 and auth_required and endpoint != "/api/v1/auth/elder/login":
                # Token may have expired, re-login once
                if self.login():
                    headers["Authorization"] = f"Bearer {self.token}"
                    req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
                    try:
                        with urllib.request.urlopen(req, timeout=timeout) as resp2:
                            content2 = resp2.read().decode("utf-8")
                            return json.loads(content2) if content2 else {}
                    except Exception:
                        pass
            return None
        except Exception:
            self.is_online = False
            return None

    def login(self) -> bool:
        """Authenticates with the backend as the elder using Access Code & PIN."""
        payload = {
            "access_code": self.access_code,
            "pin": self.pin,
            "device_label": self.device_label,
        }
        res = self._make_request("/api/v1/auth/elder/login", method="POST", payload=payload, auth_required=False)
        if res and "access_token" in res:
            self.token = res["access_token"]
            self.is_online = True
            # Refresh profile immediately
            self.fetch_profile()
            return True
        return False

    def fetch_profile(self) -> Dict[str, Any]:
        """Fetches the authenticated elder's profile."""
        res = self._make_request("/api/v1/elders/me/profile")
        if res and isinstance(res, dict):
            self.profile = res
            self.elder_id = res.get("id")
            self._save_cache()
            return self.profile
        return self.profile

    def get_preferred_name(self) -> str:
        """Returns elder's preferred name (e.g. 'Dadaji' or 'रमेश जी')."""
        if self.profile:
            pref = self.profile.get("preferred_name")
            if pref:
                return pref
            full = self.profile.get("full_name")
            if full:
                return full
        return "दादाजी"

    def get_language(self) -> str:
        """Returns elder's configured language ('hi' or 'en')."""
        if self.profile:
            return self.profile.get("language", "hi")
        return "hi"

    def update_preferences(
        self,
        language: Optional[str] = None,
        text_size: Optional[int] = None,
        preferred_name: Optional[str] = None,
    ) -> bool:
        """
        Updates elder preferences/name on the webapp backend.
        Ensures hardware changes reflect on the webapp instantly.
        """
        payload: Dict[str, Any] = {}
        if language is not None:
            payload["language"] = language
        if text_size is not None:
            payload["text_size"] = text_size
        if preferred_name is not None:
            payload["preferred_name"] = preferred_name

        if not payload:
            return False

        res = self._make_request("/api/v1/elders/me/preferences", method="PATCH", payload=payload)
        if res and isinstance(res, dict):
            self.profile = res
            self._save_cache()
            return True
        return False

    def fetch_doses(self) -> List[Dict[str, Any]]:
        """Fetches today's dose schedule for this elder from the webapp."""
        res = self._make_request("/api/v1/elders/me/doses")
        if res is not None and isinstance(res, list):
            self.doses_cache = res
            self._save_cache()
            return self.doses_cache
        return self.doses_cache

    def mark_dose_taken(self, dose_id: str) -> bool:
        """
        Marks a medicine dose as taken in the webapp backend.
        Immediately updates caregiver portal and elder dashboard with green checkmark!
        """
        res = self._make_request(f"/api/v1/doses/{dose_id}/take", method="POST")
        if res and isinstance(res, dict):
            # Update local cache status
            for d in self.doses_cache:
                if d.get("id") == dose_id:
                    d["status"] = "taken"
            self._save_cache()
            return True
        return False

    def undo_dose(self, dose_id: str) -> bool:
        """Reverts a taken dose within the 10-minute undo window in the webapp backend."""
        res = self._make_request(f"/api/v1/doses/{dose_id}/undo", method="POST")
        if res and isinstance(res, dict):
            with self._sync_lock:
                for d in self.doses_cache:
                    if d.get("id") == dose_id:
                        d["status"] = "scheduled"
                        d["can_undo"] = False
                self._save_cache()
            return True
        return False

    def mark_dose_skipped(self, dose_id: str, reason: str = "Elder requested skip") -> bool:
        """Marks dose skipped in the webapp backend."""
        payload = {"reason": reason}
        res = self._make_request(f"/api/v1/doses/{dose_id}/skip", method="POST", payload=payload)
        if res and isinstance(res, dict):
            for d in self.doses_cache:
                if d.get("id") == dose_id:
                    d["status"] = "skipped"
            self._save_cache()
            return True
        return False

    def fetch_contacts(self) -> List[Dict[str, Any]]:
        """Fetches emergency and doctor contacts from the webapp."""
        res = self._make_request("/api/v1/elders/me/contacts")
        if res is not None and isinstance(res, list):
            self.contacts_cache = res
            self._update_doctor_from_contacts()
            self._save_cache()
            return self.contacts_cache
        return self.contacts_cache

    def _update_doctor_from_contacts(self) -> None:
        """Extracts doctor contact from contacts list."""
        self.doctor_contact = None
        for c in self.contacts_cache:
            if c.get("role") == "doctor" and c.get("active", True):
                self.doctor_contact = c
                break
        # Fallback to first contact if no doctor specified
        if not self.doctor_contact and self.contacts_cache:
            self.doctor_contact = self.contacts_cache[0]

    def get_doctor_details(self) -> Optional[Dict[str, Any]]:
        """Returns doctor name, phone, and role."""
        if not self.doctor_contact:
            self.fetch_contacts()
        return self.doctor_contact

    def connect_doctor(self, channel: str = "sms", custom_text: Optional[str] = None) -> bool:
        """
        Connects elder with their doctor by triggering outbound alert / call via webapp backend.
        """
        if not self.elder_id or not self.doctor_contact:
            self.fetch_profile()
            self.fetch_contacts()

        if not self.elder_id or not self.doctor_contact:
            return False

        contact_id = self.doctor_contact.get("id")
        if not contact_id:
            return False

        if channel == "call":
            res = self._make_request(f"/api/v1/elders/{self.elder_id}/contacts/{contact_id}/call", method="POST")
        else:
            payload = {
                "channel": channel,
                "custom_text": custom_text or f"AIRA Voice Alert: Patient {self.get_preferred_name()} requests contact with their doctor.",
            }
            res = self._make_request(
                f"/api/v1/elders/{self.elder_id}/contacts/{contact_id}/message",
                method="POST",
                payload=payload,
            )
        return res is not None

    def fetch_active_sos(self) -> Optional[Dict[str, Any]]:
        """Fetches active SOS status so hardware and webapp reflect active/resolved state identically."""
        if not self.token:
            return self.active_sos
        url = f"{self.base_url}/api/v1/elders/me/sos/active"
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self.token}"}
        req = urllib.request.Request(url, headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=8.0) as resp:
                self.is_online = True
                raw = resp.read().decode("utf-8").strip()
                data = json.loads(raw) if raw else None
                with self._sync_lock:
                    if isinstance(data, dict) and data.get("status") == "active":
                        self.active_sos = data
                    else:
                        self.active_sos = None
                return self.active_sos
        except Exception:
            return self.active_sos

    def trigger_sos(self, source: str = "device", notes: Optional[str] = None) -> bool:
        """
        Triggers Emergency SOS in the webapp!
        Fires real-time alert, red banner, and escalation cascade across all caregiver screens.
        """
        api_source = "web" if source == "web" else "device"
        res = self._make_request("/api/v1/elders/me/sos", method="POST", payload={"source": api_source})
        if res and isinstance(res, dict):
            with self._sync_lock:
                self.active_sos = res
            return True

        # Fallback: public SOS trigger endpoint
        if self.elder_id:
            payload = {
                "elder_id": self.elder_id,
                "source": api_source,
            }
            res2 = self._make_request("/api/v1/sos/trigger", method="POST", payload=payload, auth_required=False)
            if res2 and isinstance(res2, dict):
                with self._sync_lock:
                    self.active_sos = res2
                return True
        return False

    def sync_all(self) -> bool:
        """Performs parallel thread-safe sync of profile, doses, medicines, contacts, SOS, and heartbeat."""
        with self._sync_lock:
            if not self.token:
                if not self.login():
                    return False
        # Execute HTTP fetches concurrently outside _sync_lock so worker threads never deadlock on it
        tasks = (
            self.fetch_profile,
            self.fetch_doses,
            self.fetch_medicines,
            self.fetch_contacts,
            self.fetch_active_sos,
            self.send_heartbeat,
        )
        with ThreadPoolExecutor(max_workers=len(tasks)) as pool:
            futures = [pool.submit(fn) for fn in tasks]
            for fut in futures:
                try:
                    fut.result()
                except Exception:
                    pass
        self.last_sync_at = time.time()
        return True

    def fetch_medicines(self) -> List[Dict[str, Any]]:
        """Fetches active medicines and stock remaining for low-stock restock alerts."""
        res = self._make_request("/api/v1/elders/me/medicines")
        if res is not None and isinstance(res, list):
            self.medicines_cache = res
            self._save_cache()
            return self.medicines_cache
        return self.medicines_cache

    def send_heartbeat(self) -> bool:
        """Publishes live hardware presence heartbeat so the web app shows AIRA Pi Live."""
        res = self._make_request(
            "/api/v1/elders/me/heartbeat",
            method="POST",
            payload={"device_label": self.device_label, "source": "raspberry_pi"},
        )
        return bool(res and isinstance(res, dict) and res.get("is_live"))

    def request_pharmacy_restock(
        self, pharmacy_name: str = "Vasundhra Medicos", medicines: Optional[List[str]] = None
    ) -> Optional[Dict[str, Any]]:
        """Queues a pharmacy restock order message (shown live on caregiver & elder web app)."""
        payload: Dict[str, Any] = {"pharmacy_name": pharmacy_name, "source": "device"}
        if medicines:
            payload["medicines"] = medicines
        res = self._make_request("/api/v1/elders/me/medicines/restock-order", method="POST", payload=payload)
        return res if isinstance(res, dict) else None

    def get_low_stock_medicines(self) -> List[Dict[str, Any]]:
        """Returns active medicines that need restocking based on threshold days or zero stock."""
        low: List[Dict[str, Any]] = []
        for m in self.medicines_cache:
            if m.get("status") != "active":
                continue
            as_needed = bool(m.get("as_needed"))
            days_rem = m.get("days_remaining")
            thresh = m.get("refill_threshold_days")
            try:
                thresh_num = int(thresh) if thresh is not None else 5
            except (TypeError, ValueError):
                thresh_num = 5
            try:
                qty = float(m.get("stock_quantity") or 0)
            except (TypeError, ValueError):
                qty = 0.0

            low_days = (days_rem is not None) and (int(days_rem) <= thresh_num)
            low_qty = (not as_needed) and (qty <= 0.0)
            if low_days or low_qty:
                low.append(m)
        return low

    def get_today_dose_breakdown(self) -> Dict[str, List[Dict[str, Any]]]:
        """Groups today's scheduled doses into taken, left (scheduled), and other (missed/skipped)."""
        taken: List[Dict[str, Any]] = []
        left: List[Dict[str, Any]] = []
        other: List[Dict[str, Any]] = []
        for d in self.doses_cache:
            st = (d.get("status") or "scheduled").lower()
            if st == "taken":
                taken.append(d)
            elif st == "scheduled":
                left.append(d)
            else:
                other.append(d)
        return {"taken": taken, "left": left, "other": other}

    def start_live_stream(self, on_event: Optional[Callable[[Dict[str, Any]], None]] = None) -> None:
        """
        Starts a background Server-Sent Events (/api/v1/stream) listener so web changes
        push to the Raspberry Pi within milliseconds instead of waiting for polls.
        """
        if on_event is not None and on_event not in self._stream_callbacks:
            self._stream_callbacks.append(on_event)

        if self._stream_thread and self._stream_thread.is_alive():
            return

        self._stream_running = True
        self._stream_thread = threading.Thread(target=self._sse_loop, daemon=True)
        self._stream_thread.start()

    def stop_live_stream(self) -> None:
        self._stream_running = False

    def _sse_loop(self) -> None:
        stream_url = f"{self.base_url}/api/v1/stream"
        while self._stream_running:
            try:
                req = urllib.request.Request(stream_url, headers={"Accept": "text/event-stream"}, method="GET")
                with urllib.request.urlopen(req, timeout=35.0) as resp:
                    self.is_online = True
                    event_name = ""
                    while self._stream_running:
                        raw_line = resp.readline()
                        if not raw_line:
                            break
                        line = raw_line.decode("utf-8", errors="ignore").strip()
                        if line.startswith("event:"):
                            event_name = line[6:].strip()
                        elif line.startswith("data:") and event_name == "sync":
                            try:
                                evt = json.loads(line[5:].strip())
                            except Exception:
                                evt = {"type": "all"}
                            # Filter out events for other elders if elder_id is known
                            evt_elder = evt.get("elder_id")
                            if evt_elder and self.elder_id and str(evt_elder) != str(self.elder_id):
                                continue
                            self.sync_all()
                            for cb in list(self._stream_callbacks):
                                try:
                                    cb(evt)
                                except Exception:
                                    pass
                            event_name = ""
                        elif not line:
                            event_name = ""
            except Exception:
                if self._stream_running:
                    time.sleep(3.0)

    def get_due_or_upcoming_doses(self, window_minutes: int = 45) -> List[Dict[str, Any]]:
        """
        Returns doses that are currently scheduled around current time
        or are due for reminder.
        """
        now = datetime.datetime.now()
        current_time_str = now.strftime("%H:%M")
        now_dt = datetime.datetime.strptime(current_time_str, "%H:%M")

        due_doses: List[Dict[str, Any]] = []
        for d in self.doses_cache:
            if d.get("status") != "scheduled":
                continue

            sched_time_str = d.get("scheduled_time", "")
            if not sched_time_str:
                continue

            # Parse HH:MM:SS or HH:MM
            try:
                parts = sched_time_str.split(":")
                dose_time_str = f"{int(parts[0]):02d}:{int(parts[1]):02d}"
                dose_dt = datetime.datetime.strptime(dose_time_str, "%H:%M")
                diff_sec = (dose_dt - now_dt).total_seconds()
                diff_min = diff_sec / 60.0

                # Due if within window_minutes before or up to 60 minutes after
                if -60 <= diff_min <= window_minutes:
                    due_doses.append(d)
            except Exception:
                continue

        return due_doses

    def format_medicines_summary(self) -> str:
        """
        Formats a clean, conversational summary of today's medicines
        for injection into Gemini prompt or spoken output.
        """
        if not self.doses_cache:
            return "आज के लिए कोई निर्धारित दवाइयां नहीं मिलीं।"

        lines = []
        for d in self.doses_cache:
            name = d.get("medicine_name", "दवा")
            strength = d.get("strength", "")
            time_raw = d.get("scheduled_time", "")
            time_clean = time_raw[:5] if len(time_raw) >= 5 else time_raw
            status = d.get("status", "scheduled")
            instr = d.get("instructions") or ""

            status_hi = "ले ली गई है (Taken)" if status == "taken" else ("छूट गई (Missed)" if status == "missed" else "बाकी है (Pending)")
            lines.append(f"- {name} {strength} (समय: {time_clean}, स्थिति: {status_hi}){f' [नोट: {instr}]' if instr else ''}")

        return "\n".join(lines)


# Singleton instance
_client_instance: Optional[AiraApiClient] = None


def get_api_client(base_url: str | None = None, access_code: str | None = None, pin: str | None = None) -> AiraApiClient:
    """Returns singleton API client instance."""
    global _client_instance
    if _client_instance is None or base_url or access_code or pin:
        _client_instance = AiraApiClient(base_url=base_url, access_code=access_code, pin=pin)
    return _client_instance
