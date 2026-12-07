"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Heart,
  LogOut,
  MessageSquare,
  Moon,
  Phone,
  Pill,
  RefreshCw,
  Sun,
  Sunrise,
  Sunset,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import { AiraLogo } from "@/components/aira-logo";
import { MedicineAlarmBanner } from "@/components/medicine-alarm-banner";
import { emitLocalSync, setStateIfChanged, useLiveSync } from "@/lib/use-live-sync";
import {
  isSosSirenPlaying,
  playMedicineChime,
  startContinuousSosSiren,
  stopSosSiren,
} from "@/lib/audio-alerts";

interface ElderProfile {
  id: string;
  full_name: string;
  preferred_name: string | null;
  language: string;
  timezone: string;
  text_size: number; // 0: normal, 1: large, 2: xlarge
}

interface DoseItem {
  id: string;
  elder_id: string;
  medicine_id: string;
  scheduled_date: string;
  scheduled_time: string;
  scheduled_at: string;
  medicine_name: string;
  dose_label: string;
  instructions: string | null;
  color_tag: string | null;
  status: "scheduled" | "taken" | "missed" | "skipped";
  can_undo: boolean;
  taken_at_timestamp?: number;
}

interface ElderMedicineStock {
  id: string;
  name: string;
  strength?: string | null;
  status: string;
  as_needed: boolean;
  stock_quantity: number;
  dose_unit: string;
  refill_threshold_days: number;
  days_remaining?: number | null;
}

interface ContactItem {
  id: string;
  full_name: string;
  role: "family" | "doctor" | "neighbour";
  phone_e164: string;
  whatsapp_e164?: string | null;
  escalation_order: number;
}

// Sound synthesized using Web Audio API
function playAlertChime(isSos: boolean = false) {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();

    if (isSos) {
      // Urgent two-tone siren
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.3);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.6);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.01, ctx.currentTime + 1.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 1.2);
    } else {
      // Gentle confirmation chime
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.15); // E5
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.01, ctx.currentTime + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.5);
    }
  } catch {
    // Ignore audio autoplay restrictions
  }
}

export default function ElderSimpleViewPage() {
  const t = useTranslations("elder");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();

  const [activeTab, setActiveTab] = React.useState<"medicines" | "contacts">("medicines");
  const [profile, setProfile] = React.useState<ElderProfile | null>(null);
  const [doses, setDoses] = React.useState<DoseItem[]>([]);
  const [lowStockMeds, setLowStockMeds] = React.useState<ElderMedicineStock[]>([]);
  const [restockSending, setRestockSending] = React.useState(false);
  const [restockNotice, setRestockNotice] = React.useState<string | null>(null);
  const [contacts, setContacts] = React.useState<ContactItem[]>([]);
  const [textSize, setTextSize] = React.useState<number>(1); // Default large
  const [loading, setLoading] = React.useState(true);
  const [isOnline, setIsOnline] = React.useState(true);
  const [currentTime, setCurrentTime] = React.useState("");
  const [currentDate, setCurrentDate] = React.useState("");

  // SOS hold state (2-second hold required)
  const [sosProgress, setSosProgress] = React.useState(0);
  const [isHoldingSos, setIsHoldingSos] = React.useState(false);
  const [sosActive, setSosActive] = React.useState(false);
  const [sosOfflineAlert, setSosOfflineAlert] = React.useState(false);
  const holdTimerRef = React.useRef<NodeJS.Timeout | null>(null);
  const progressIntervalRef = React.useRef<NodeJS.Timeout | null>(null);

  // Undo countdown timers for taken doses
  const [undoTimeLeft, setUndoTimeLeft] = React.useState<Record<string, number>>({});
  const lastRemoteLanguageRef = React.useRef<string | null>(null);

  // Clock tick
  React.useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString(locale === "hi" ? "hi-IN" : "en-US", {
          hour: "2-digit",
          minute: "2-digit",
        })
      );
      setCurrentDate(
        now.toLocaleDateString(locale === "hi" ? "hi-IN" : "en-US", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, [locale]);

  // Online / Offline status
  React.useEffect(() => {
    setIsOnline(navigator.onLine);
    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineQueue();
      fetchElderData();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Register PWA Service Worker (ELD-V5)
  React.useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
        // Soft fail
      });
    }
  }, []);

  // Sync queued offline dose markings when back online
  const syncOfflineQueue = async () => {
    try {
      const rawQueue = localStorage.getItem("aira_offline_dose_queue");
      if (!rawQueue) return;
      const queue: Array<{ doseId: string; action: "take" | "undo" }> = JSON.parse(rawQueue);
      if (!queue.length) return;

      for (const item of queue) {
        if (item.action === "take") {
          await fetch(`/api/v1/doses/${item.doseId}/take`, { method: "POST" });
        } else if (item.action === "undo") {
          await fetch(`/api/v1/doses/${item.doseId}/undo`, { method: "POST" });
        }
      }
      localStorage.removeItem("aira_offline_dose_queue");
    } catch {
      // Ignored
    }
  };

  // Fetch Elder Profile, Doses and Contacts
  const fetchElderData = React.useCallback(async () => {
    try {
      // 1. Profile
      const profRes = await fetch("/api/v1/elders/me/profile");
      if (profRes.ok) {
        const profData: ElderProfile = await profRes.json();
        setStateIfChanged<ElderProfile | null>(setProfile, profData);
        if (typeof profData.text_size === "number") {
          setTextSize((prev) => (prev === profData.text_size ? prev : profData.text_size));
        }
        // Only redirect locale when remote language preference genuinely changed from what we last observed
        const prevRemoteLang = lastRemoteLanguageRef.current;
        if (profData.language === "hi" || profData.language === "en") {
          lastRemoteLanguageRef.current = profData.language;
          if (prevRemoteLang !== null && prevRemoteLang !== profData.language && profData.language !== locale) {
            router.push(`/${profData.language}/elder`);
          }
        }
        localStorage.setItem("aira_elder_profile", JSON.stringify(profData));
      } else if (!navigator.onLine) {
        const cachedProf = localStorage.getItem("aira_elder_profile");
        if (cachedProf) setStateIfChanged(setProfile, JSON.parse(cachedProf));
      } else if (profRes.status === 401 || profRes.status === 403) {
        // Not authenticated as elder
        router.push(`/${locale}/login`);
        return;
      }

      // 2. Doses
      const dosesRes = await fetch("/api/v1/elders/me/doses");
      if (dosesRes.ok) {
        const dosesData: DoseItem[] = await dosesRes.json();
        setStateIfChanged(setDoses, dosesData);
        localStorage.setItem("aira_elder_doses", JSON.stringify(dosesData));

        // Preserve already-ticking undo countdowns instead of resetting them on every poll
        setUndoTimeLeft((prev) => {
          const next: Record<string, number> = {};
          let changed = false;
          dosesData.forEach((d) => {
            if (d.status === "taken" && d.can_undo) {
              if (prev[d.id] !== undefined) {
                next[d.id] = prev[d.id];
              } else {
                next[d.id] = 600;
                changed = true;
              }
            }
          });
          if (!changed && Object.keys(prev).length === Object.keys(next).length) {
            return prev;
          }
          return next;
        });
      } else if (!navigator.onLine) {
        const cachedDoses = localStorage.getItem("aira_elder_doses");
        if (cachedDoses) setStateIfChanged(setDoses, JSON.parse(cachedDoses));
      }

      // 3. Contacts
      const contactsRes = await fetch("/api/v1/elders/me/contacts");
      if (contactsRes.ok) {
        const contactsData: ContactItem[] = await contactsRes.json();
        setStateIfChanged(setContacts, contactsData);
        localStorage.setItem("aira_elder_contacts", JSON.stringify(contactsData));
      } else if (!navigator.onLine) {
        const cachedContacts = localStorage.getItem("aira_elder_contacts");
        if (cachedContacts) setStateIfChanged(setContacts, JSON.parse(cachedContacts));
      }

      // 4. Active SOS status (hard sync with caregiver resolve & Pi hardware triggers)
      const sosRes = await fetch("/api/v1/elders/me/sos/active");
      if (sosRes.ok) {
        const sosData = await sosRes.json();
        const isActiveNow = Boolean(sosData && sosData.status === "active");
        setSosActive((wasActive) => {
          if (isActiveNow && !wasActive) {
            startContinuousSosSiren();
          } else if (!isActiveNow && wasActive) {
            stopSosSiren();
          }
          return isActiveNow;
        });
      }

      // 5. Low-stock medicines (for restock alert banner)
      const medsRes = await fetch("/api/v1/elders/me/medicines");
      if (medsRes.ok) {
        const medsData: ElderMedicineStock[] = await medsRes.json();
        const low = medsData.filter((m) => {
          if (m.status !== "active") return false;
          const lowDays =
            m.days_remaining !== null &&
            m.days_remaining !== undefined &&
            m.days_remaining <= m.refill_threshold_days;
          const lowQty = !m.as_needed && Number(m.stock_quantity) <= 0;
          return lowDays || lowQty;
        });
        setStateIfChanged(setLowStockMeds, low);
      }
    } catch {
      // Load offline fallback cache
      const cachedProf = localStorage.getItem("aira_elder_profile");
      if (cachedProf) setProfile(JSON.parse(cachedProf));
      const cachedDoses = localStorage.getItem("aira_elder_doses");
      if (cachedDoses) setDoses(JSON.parse(cachedDoses));
      const cachedContacts = localStorage.getItem("aira_elder_contacts");
      if (cachedContacts) setContacts(JSON.parse(cachedContacts));
    } finally {
      setLoading(false);
    }
  }, [locale, router]);

  React.useEffect(() => {
    fetchElderData();
  }, [fetchElderData]);

  useLiveSync(fetchElderData, {
    eventTypes: ["profile_updated", "dose_updated", "medicine_updated", "contact_updated", "sos_updated"],
    intervalMs: 4000,
  });

  // Clean up sirens when navigating away
  React.useEffect(() => {
    return () => {
      stopSosSiren();
    };
  }, []);

  // Undo countdown tick
  React.useEffect(() => {
    const timer = setInterval(() => {
      setUndoTimeLeft((prev) => {
        let changed = false;
        const next = { ...prev };
        Object.keys(next).forEach((id) => {
          if (next[id] > 0) {
            next[id] -= 1;
            changed = true;
          } else {
            delete next[id];
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Update text size preference
  const handleChangeTextSize = async (newSize: number) => {
    setTextSize(newSize);
    if (navigator.onLine) {
      try {
        await fetch("/api/v1/elders/me/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text_size: newSize }),
        });
        emitLocalSync("profile_updated");
      } catch {
        // Ignored
      }
    }
  };

  // Switch Language
  const handleSwitchLanguage = async (targetLocale: string) => {
    if (targetLocale === locale) return;
    if (navigator.onLine) {
      try {
        await fetch("/api/v1/elders/me/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ language: targetLocale }),
        });
        emitLocalSync("profile_updated");
      } catch {
        // Ignored
      }
    }
    router.push(`/${targetLocale}/elder`);
  };

  // Sign out
  const handleSignOut = async () => {
    if (window.confirm(t("confirmSignOut"))) {
      try {
        if (typeof window !== "undefined") {
          try {
            localStorage.removeItem("aira_selected_elder_id");
            localStorage.removeItem("aira_elder_profile");
            localStorage.removeItem("aira_elder_doses");
            localStorage.removeItem("aira_elder_contacts");
          } catch {
            // Ignored
          }
        }
        await fetch("/api/v1/auth/logout", { method: "POST" });
      } catch {
        // Ignored
      }
      window.location.href = `/${locale}/login`;
    }
  };

  // Mark dose as Taken (ELD-V2)
  const handleTakeDose = async (doseId: string) => {
    playMedicineChime();
    if (navigator.vibrate) navigator.vibrate(80);

    // Optimistic update
    setDoses((prev) =>
      prev.map((d) => (d.id === doseId ? { ...d, status: "taken", can_undo: true } : d))
    );
    setUndoTimeLeft((prev) => ({ ...prev, [doseId]: 600 })); // 10 minutes

    if (!navigator.onLine) {
      // Queue offline action
      const queue = JSON.parse(localStorage.getItem("aira_offline_dose_queue") || "[]");
      queue.push({ doseId, action: "take" });
      localStorage.setItem("aira_offline_dose_queue", JSON.stringify(queue));
      return;
    }

    try {
      const res = await fetch(`/api/v1/doses/${doseId}/take`, { method: "POST" });
      if (!res.ok) fetchElderData(); // revert on failure
      else emitLocalSync("dose_updated", profile?.id, { dose_id: doseId, status: "taken" });
    } catch {
      // Queue on network failure
      const queue = JSON.parse(localStorage.getItem("aira_offline_dose_queue") || "[]");
      queue.push({ doseId, action: "take" });
      localStorage.setItem("aira_offline_dose_queue", JSON.stringify(queue));
    }
  };

  // Undo Taken Dose (10-minute window)
  const handleUndoDose = async (doseId: string) => {
    // Optimistic revert
    setDoses((prev) =>
      prev.map((d) => (d.id === doseId ? { ...d, status: "scheduled", can_undo: false } : d))
    );
    setUndoTimeLeft((prev) => {
      const next = { ...prev };
      delete next[doseId];
      return next;
    });

    if (!navigator.onLine) {
      const queue = JSON.parse(localStorage.getItem("aira_offline_dose_queue") || "[]");
      queue.push({ doseId, action: "undo" });
      localStorage.setItem("aira_offline_dose_queue", JSON.stringify(queue));
      return;
    }

    try {
      const res = await fetch(`/api/v1/doses/${doseId}/undo`, { method: "POST" });
      if (!res.ok) fetchElderData();
      else emitLocalSync("dose_updated", profile?.id, { dose_id: doseId, status: "scheduled" });
    } catch {
      const queue = JSON.parse(localStorage.getItem("aira_offline_dose_queue") || "[]");
      queue.push({ doseId, action: "undo" });
      localStorage.setItem("aira_offline_dose_queue", JSON.stringify(queue));
    }
  };

  const touchStartPos = React.useRef<{ x: number; y: number } | null>(null);

  // 2-Second Hold-to-Activate SOS Logic (ELD-V4)
  const startSosHold = () => {
    setIsHoldingSos(true);
    setSosProgress(0);
    if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(30);

    const startTime = Date.now();
    const duration = 2000; // 2 seconds

    progressIntervalRef.current = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(100, Math.round((elapsed / duration) * 100));
      setSosProgress(progress);
    }, 40);

    holdTimerRef.current = setTimeout(() => {
      triggerSosNow();
    }, duration);
  };

  const handleTouchStartSos = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    touchStartPos.current = { x: touch.clientX, y: touch.clientY };
    startSosHold();
  };

  const handleTouchMoveSos = (e: React.TouchEvent) => {
    if (!touchStartPos.current) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - touchStartPos.current.x);
    const dy = Math.abs(touch.clientY - touchStartPos.current.y);
    if (dx > 12 || dy > 12) {
      cancelSosHold();
    }
  };

  const cancelSosHold = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    setIsHoldingSos(false);
    setSosProgress(0);
  };

  const triggerSosNow = async () => {
    cancelSosHold();
    startContinuousSosSiren();
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 600]);

    if (!navigator.onLine) {
      setSosOfflineAlert(true);
      return;
    }

    try {
      const res = await fetch("/api/v1/elders/me/sos", { method: "POST" });
      if (res.ok) {
        setSosActive(true);
        emitLocalSync("sos_updated", profile?.id, { status: "active" });
      } else {
        setSosOfflineAlert(true);
      }
    } catch {
      setSosOfflineAlert(true);
    }
  };

  // Segment Doses into 4 Periods (ELD-V2)
  const getPeriodDoses = () => {
    const periods: {
      morning: DoseItem[];
      afternoon: DoseItem[];
      evening: DoseItem[];
      night: DoseItem[];
    } = { morning: [], afternoon: [], evening: [], night: [] };

    doses.forEach((d) => {
      const hour = parseInt(d.scheduled_time.split(":")[0], 10);
      if (hour >= 5 && hour < 12) {
        periods.morning.push(d);
      } else if (hour >= 12 && hour < 17) {
        periods.afternoon.push(d);
      } else if (hour >= 17 && hour < 21) {
        periods.evening.push(d);
      } else {
        periods.night.push(d);
      }
    });

    return periods;
  };

  const periodDoses = getPeriodDoses();

  // Typography scale based on elder text_size (0: normal, 1: large, 2: xlarge)
  const fontScale = {
    title: textSize === 2 ? "text-3xl sm:text-4xl" : textSize === 1 ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl",
    time: textSize === 2 ? "text-4xl sm:text-5xl font-black" : textSize === 1 ? "text-3xl sm:text-4xl font-extrabold" : "text-2xl sm:text-3xl font-bold",
    medName: textSize === 2 ? "text-2xl sm:text-3xl font-black" : textSize === 1 ? "text-xl sm:text-2xl font-bold" : "text-lg sm:text-xl font-bold",
    body: textSize === 2 ? "text-lg sm:text-xl" : textSize === 1 ? "text-base sm:text-lg" : "text-sm sm:text-base",
    button: textSize === 2 ? "text-xl sm:text-2xl py-5 px-8" : textSize === 1 ? "text-lg sm:text-xl py-4 px-6" : "text-base sm:text-lg py-3 px-5",
  };

  const formatSeconds = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-bg-app flex flex-col items-center justify-center p-6 text-center">
        <AiraLogo size="lg" animateHeartbeat={true} className="mb-4" />
        <p className="text-xl font-bold text-text-primary">{tCommon("loading")}</p>
      </div>
    );
  }

  const primaryContact = contacts[0] || null;
  const totalDosesCount = doses.length;
  const takenDosesCount = doses.filter((d) => d.status === "taken").length;

  return (
    <div className="min-h-screen min-h-[100dvh] bg-[#FFF8F1] text-[#2B2623] flex flex-col font-sans select-none overflow-x-hidden pb-[calc(6rem+env(safe-area-inset-bottom,0px))]">
      {/* Clean Header on #FFF8F1 */}
      <header className="sticky top-0 z-30 bg-[#FFF8F1]/95 backdrop-blur-md border-b border-[#EADBCF]/30 px-2.5 sm:px-8 py-2.5 sm:py-3.5 pt-[max(0.75rem,env(safe-area-inset-top,0px))] animate-header-rise">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-1.5 sm:gap-4">
          {/* Brand & Greeting */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <AiraLogo size="sm" className="shrink-0 sm:w-10 sm:h-10" />
            <div className="min-w-0">
              <p className="text-[10px] sm:text-xs font-extrabold uppercase tracking-[0.14em] text-[#6B5F58] truncate">
                {t("greeting")}
              </p>
              <h1 className="text-base sm:text-2xl font-black tracking-tight text-[#2B2623] truncate leading-tight">
                {profile?.preferred_name || profile?.full_name || "Care"}
              </h1>
            </div>
          </div>

          {/* Accessibility Controls: Text Size & Language */}
          <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
            {!isOnline && (
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white text-[#D97706] border border-[#EADBCF]/40 text-xs font-extrabold">
                <WifiOff className="w-4 h-4 text-[#C62828]" />
                <span>{t("offlineNotice")}</span>
              </div>
            )}

            {/* Text Size Stepper (A / A+ / A++) */}
            <div className="flex items-center bg-white rounded-[14px] p-0.5 sm:p-1 border border-[#EADBCF]/40">
              <button
                type="button"
                onClick={() => handleChangeTextSize(0)}
                className={`px-1.5 py-1 sm:px-2.5 rounded-[10px] text-[11px] sm:text-xs font-extrabold medical-transition ${
                  textSize === 0 ? "bg-[#2B2623] text-white" : "text-[#6B5F58] hover:text-[#2B2623]"
                }`}
                title="Normal text"
              >
                A
              </button>
              <button
                type="button"
                onClick={() => handleChangeTextSize(1)}
                className={`px-1.5 py-1 sm:px-2.5 rounded-[10px] text-[11px] sm:text-sm font-extrabold medical-transition ${
                  textSize === 1 ? "bg-[#2B2623] text-white" : "text-[#6B5F58] hover:text-[#2B2623]"
                }`}
                title="Large text"
              >
                A+
              </button>
              <button
                type="button"
                onClick={() => handleChangeTextSize(2)}
                className={`px-1.5 py-1 sm:px-2.5 rounded-[10px] text-[11px] sm:text-base font-extrabold medical-transition ${
                  textSize === 2 ? "bg-[#2B2623] text-white" : "text-[#6B5F58] hover:text-[#2B2623]"
                }`}
                title="Extra large text"
              >
                A++
              </button>
            </div>

            {/* Language Toggle */}
            <div className="flex items-center bg-white rounded-[14px] p-0.5 sm:p-1 border border-[#EADBCF]/40 text-[11px] sm:text-xs font-extrabold">
              <button
                type="button"
                onClick={() => handleSwitchLanguage("hi")}
                className={`px-1.5 py-1 sm:px-2.5 rounded-[10px] medical-transition ${
                  locale === "hi" ? "bg-[#2B2623] text-white" : "text-[#6B5F58] hover:text-[#2B2623]"
                }`}
              >
                <span className="sm:hidden">हिं</span>
                <span className="hidden sm:inline">हिन्दी</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchLanguage("en")}
                className={`px-1.5 py-1 sm:px-2.5 rounded-[10px] medical-transition ${
                  locale === "en" ? "bg-[#2B2623] text-white" : "text-[#6B5F58] hover:text-[#2B2623]"
                }`}
              >
                EN
              </button>
            </div>

            {/* Sign Out */}
            <button
              type="button"
              onClick={handleSignOut}
              title={t("signOut")}
              className="w-8 h-8 sm:w-9 sm:h-9 inline-flex items-center justify-center rounded-full bg-white border border-[#EADBCF]/45 text-[#6B5F58] hover:text-[#2B2623] medical-transition active:scale-95 shrink-0"
            >
              <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-4xl w-full mx-auto px-3.5 sm:px-6 pt-5 space-y-6">
        {/* Offline Banner for Elder */}
        {!isOnline && (
          <div className="sm:hidden p-3.5 bg-white rounded-[20px] border border-[#EADBCF]/40 flex items-center justify-between text-xs font-bold text-[#2B2623]">
            <div className="flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-[#C62828] shrink-0" />
              <span>{t("offlineNotice")}</span>
            </div>
            <span className="text-[11px] font-medium text-[#6B5F58]">{t("todaySubtitle")}</span>
          </div>
        )}

        {/* 40px Medical Hero Clock & Daily Progress Card */}
        <div className="medical-hero-card p-5 sm:p-7">
          <div
            aria-hidden="true"
            className="absolute -top-8 -right-8 w-36 h-36 rounded-full bg-[#EADBCF]/25 pointer-events-none"
          />

          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-[20px] bg-[#FFF8F1] border border-[#EADBCF]/40 flex items-center justify-center text-3xl shrink-0">
                🩺
              </div>
              <div>
                <p className="text-[10px] sm:text-xs font-bold uppercase tracking-[0.14em] text-[#6B5F58]">
                  {currentDate}
                </p>
                <div className="clock-face text-4xl sm:text-5xl font-black text-[#2B2623] leading-none mt-1">
                  {currentTime}
                </div>
              </div>
            </div>

            <div className="bento-metric-card px-4 py-3 flex items-center gap-3 self-start sm:self-auto">
              <div className="w-8 h-8 rounded-full bg-[#C62828]/10 text-[#C62828] flex items-center justify-center shrink-0">
                <Pill className="w-4 h-4" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B5F58] block">
                  {locale === "hi" ? "आज की दवाइयां" : "TODAY'S MEDICINES"}
                </span>
                <p className="text-[14px] font-black text-[#2B2623] clock-face">
                  {takenDosesCount} / {totalDosesCount} {t("takenState")}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* LARGE EMERGENCY SOS BUTTON (ELD-V4 — High-Impact Red #C62828) */}
        <div className="bg-white rounded-[32px] p-4 sm:p-5 border border-[#C62828]/25 shadow-[0_20px_50px_-12px_rgba(198,40,40,0.10)]">
          {sosActive ? (
            <div className="p-6 bg-red-50 rounded-2xl border-2 border-red-500 text-center space-y-3 animate-in fade-in">
              <div className="w-16 h-16 rounded-full bg-red-600 text-white flex items-center justify-center mx-auto shadow-lg animate-pulse">
                <Heart className="w-9 h-9 fill-current" />
              </div>
              <h2 className={`font-black text-red-900 ${fontScale.title}`}>
                {t("sosSent")}
              </h2>
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    stopSosSiren();
                    setSosActive(false);
                  }}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-stone-200 text-stone-900 font-black text-base shadow-sm hover:bg-stone-300 active:scale-95 transition-all w-full sm:w-auto"
                >
                  <VolumeX className="w-5 h-5 text-stone-700" />
                  <span>{locale === "hi" ? "सायरन बंद करें" : "Silence Siren"}</span>
                </button>
                {primaryContact && (
                  <>
                    <a
                      href={`tel:${primaryContact.phone_e164}`}
                      className="inline-flex items-center justify-center gap-3 px-6 py-3.5 rounded-2xl bg-emerald-600 text-white font-bold text-lg shadow-md hover:bg-emerald-700 active:scale-95 transition-all w-full sm:w-auto"
                    >
                      <Phone className="w-6 h-6 fill-current" />
                      <span>{primaryContact.full_name}: {t("call")}</span>
                    </a>
                    <a
                      href={`https://wa.me/${(primaryContact.whatsapp_e164 || primaryContact.phone_e164).replace(/[^\d]/g, "")}?text=${encodeURIComponent("EMERGENCY SOS: I need urgent help! Please contact me immediately.")}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-3 px-6 py-3.5 rounded-2xl bg-[#25D366] text-white font-bold text-lg shadow-md hover:bg-[#128C7E] active:scale-95 transition-all w-full sm:w-auto"
                    >
                      <MessageSquare className="w-6 h-6 shrink-0" />
                      <span>{t("sosWhatsappPrimary")}</span>
                    </a>
                  </>
                )}
              </div>
            </div>
          ) : sosOfflineAlert ? (
            <div className="p-5 bg-amber-50 rounded-2xl border-2 border-amber-400 text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-amber-500 text-white flex items-center justify-center mx-auto shadow-md">
                <AlertCircle className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-bold text-amber-950">
                {t("sosOffline")}
              </h2>
              {primaryContact && (
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                  <a
                    href={`tel:${primaryContact.phone_e164}`}
                    className="inline-flex items-center justify-center gap-3 px-8 py-4 rounded-2xl bg-emerald-600 text-white font-extrabold text-xl shadow-lg hover:bg-emerald-700 active:scale-95 transition-all w-full sm:w-auto"
                  >
                    <Phone className="w-6 h-6 fill-current" />
                    <span>{t("call")} {primaryContact.full_name}</span>
                  </a>
                  <a
                    href={`sms:${primaryContact.phone_e164}?body=${encodeURIComponent("EMERGENCY: Please call me immediately!")}`}
                    className="inline-flex items-center justify-center gap-3 px-6 py-4 rounded-2xl bg-amber-700 text-white font-bold text-lg shadow-md hover:bg-amber-800 active:scale-95 transition-all w-full sm:w-auto"
                  >
                    <MessageSquare className="w-6 h-6 shrink-0" />
                    <span>{t("sms")}</span>
                  </a>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 text-center">
              <button
                type="button"
                onMouseDown={startSosHold}
                onMouseUp={cancelSosHold}
                onMouseLeave={cancelSosHold}
                onTouchStart={handleTouchStartSos}
                onTouchMove={handleTouchMoveSos}
                onTouchEnd={cancelSosHold}
                onTouchCancel={cancelSosHold}
                className={`relative w-full overflow-hidden rounded-2xl transition-all shadow-md active:scale-[0.98] select-none ${
                  isHoldingSos ? "bg-red-700 ring-4 ring-red-400" : "bg-red-600 hover:bg-red-700"
                }`}
                style={{ minHeight: "84px", touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
              >
                {/* Visual Fill Progress for 2-second hold */}
                <div
                  className="absolute left-0 top-0 bottom-0 bg-red-800/80 transition-all duration-75 ease-linear pointer-events-none"
                  style={{ width: `${sosProgress}%` }}
                />

                <div className="relative z-10 py-5 px-6 flex items-center justify-center gap-3.5 text-white">
                  <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                    <Heart className="w-6 h-6 fill-current text-white" />
                  </div>
                  <div className="text-left">
                    <p className="font-black text-xl sm:text-2xl tracking-tight leading-tight">
                      {isHoldingSos ? t("sosHolding") : t("sosButton")}
                    </p>
                    <p className="text-xs sm:text-sm text-red-100 font-medium mt-0.5">
                      {t("callPrompt")}
                    </p>
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>

        {/* Low-stock medicine restock alert banner */}
        {lowStockMeds.length > 0 && (
          <div className="bg-white rounded-[24px] p-4 sm:p-5 border border-[#C62828]/25 shadow-soft space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-[#C62828]/10 text-[#C62828] flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className={`font-black text-[#2B2623] ${fontScale.body}`}>
                  {locale === "hi" ? "दवाई खत्म होने वाली है (Restock Alert)" : "Medicine Restock Needed"}
                </h3>
                <p className="text-sm sm:text-base font-semibold text-[#6B5F58] mt-0.5">
                  {lowStockMeds
                    .map((m) =>
                      locale === "hi"
                        ? `${m.name}${m.strength ? ` ${m.strength}` : ""} (${m.days_remaining ?? 0} दिन बाकी)`
                        : `${m.name}${m.strength ? ` ${m.strength}` : ""} (${m.days_remaining ?? 0}d left)`
                    )
                    .join(" • ")}
                </p>
                {restockNotice && (
                  <p className="text-sm font-extrabold text-[#B5472F] mt-1.5 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{restockNotice}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={restockSending}
                onClick={async () => {
                  setRestockSending(true);
                  try {
                    const labels = lowStockMeds.map((m) => (m.strength ? `${m.name} ${m.strength}` : m.name));
                    const r = await fetch("/api/v1/elders/me/medicines/restock-order", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ pharmacy_name: "Vasundhra Medicos", medicines: labels, source: "web" }),
                    });
                    if (r.ok) {
                      setRestockNotice(
                        locale === "hi"
                          ? "वसुंधरा मेडिकोस को ऑर्डर संदेश तैयार कर दिया गया है।"
                          : "Order alert sent for Vasundhra Medicos."
                      );
                      emitLocalSync("medicine_updated");
                    }
                  } finally {
                    setRestockSending(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#C62828] text-white font-extrabold text-sm hover:bg-[#B71C1C] disabled:opacity-60 active:scale-95 medical-transition"
              >
                <MessageSquare className="w-4 h-4" />
                <span>
                  {restockSending
                    ? locale === "hi"
                      ? "भेजा जा रहा है..."
                      : "Sending..."
                    : locale === "hi"
                    ? "वसुंधरा मेडिकोस को ऑर्डर भेजें"
                    : "Message Vasundhra Medicos"}
                </span>
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Hello Vasundhra Medicos, please prepare a medicine restock order for ${profile?.preferred_name || profile?.full_name || "Elder"}: ${lowStockMeds.map((m) => (m.strength ? `${m.name} ${m.strength}` : m.name)).join(", ")}.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#B5472F] text-white font-extrabold text-sm hover:bg-[#983823] active:scale-95 medical-transition"
              >
                <span>WhatsApp Vasundhra Medicos</span>
              </a>
            </div>
          </div>
        )}

        {/* Section Tabs: Today's Medicines vs Family & Contacts */}
        <div className="grid grid-cols-2 p-1.5 bg-white rounded-full gap-1 border border-[#EADBCF]/35 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab("medicines")}
            className={`py-3 px-4 rounded-full font-extrabold medical-transition flex items-center justify-center gap-2.5 ${fontScale.body} ${
              activeTab === "medicines"
                ? "bg-[#2B2623] text-white"
                : "text-[#6B5F58] hover:text-[#2B2623]"
            }`}
          >
            <Pill className={`w-5 h-5 ${activeTab === "medicines" ? "text-[#C62828]" : "text-[#2B2623]"}`} />
            <span>{t("tabMedicines")}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("contacts")}
            className={`py-3 px-4 rounded-full font-extrabold medical-transition flex items-center justify-center gap-2.5 ${fontScale.body} ${
              activeTab === "contacts"
                ? "bg-[#2B2623] text-white"
                : "text-[#6B5F58] hover:text-[#2B2623]"
            }`}
          >
            <Phone className={`w-5 h-5 ${activeTab === "contacts" ? "text-[#EADBCF]" : "text-[#B5472F]"}`} />
            <span>{t("tabContacts")}</span>
          </button>
        </div>

        {/* TAB 1: TODAY'S MEDICINES (ELD-V2) */}
        {activeTab === "medicines" && (
          <div className="space-y-6 animate-in fade-in">
            {/* Period 1: Morning (सुबह, 05:00 - 11:59) */}
            <PeriodCard
              title={t("morning")}
              timeRange="05:00 - 11:59"
              icon={Sunrise}
              iconColor="text-amber-500"
              bgColor="bg-amber-50/70"
              borderColor="border-amber-200"
              doses={periodDoses.morning}
              fontScale={fontScale}
              t={t}
              undoTimeLeft={undoTimeLeft}
              formatSeconds={formatSeconds}
              onTake={handleTakeDose}
              onUndo={handleUndoDose}
            />

            {/* Period 2: Afternoon (दोपहर, 12:00 - 16:59) */}
            <PeriodCard
              title={t("afternoon")}
              timeRange="12:00 - 16:59"
              icon={Sun}
              iconColor="text-orange-500"
              bgColor="bg-orange-50/70"
              borderColor="border-orange-200"
              doses={periodDoses.afternoon}
              fontScale={fontScale}
              t={t}
              undoTimeLeft={undoTimeLeft}
              formatSeconds={formatSeconds}
              onTake={handleTakeDose}
              onUndo={handleUndoDose}
            />

            {/* Period 3: Evening (शाम, 17:00 - 20:59) */}
            <PeriodCard
              title={t("evening")}
              timeRange="17:00 - 20:59"
              icon={Sunset}
              iconColor="text-indigo-500"
              bgColor="bg-indigo-50/70"
              borderColor="border-indigo-200"
              doses={periodDoses.evening}
              fontScale={fontScale}
              t={t}
              undoTimeLeft={undoTimeLeft}
              formatSeconds={formatSeconds}
              onTake={handleTakeDose}
              onUndo={handleUndoDose}
            />

            {/* Period 4: Night (रात, 21:00 - 04:59) */}
            <PeriodCard
              title={t("night")}
              timeRange="21:00 - 04:59"
              icon={Moon}
              iconColor="text-emerald-500"
              bgColor="bg-emerald-50/70"
              borderColor="border-blue-200"
              doses={periodDoses.night}
              fontScale={fontScale}
              t={t}
              undoTimeLeft={undoTimeLeft}
              formatSeconds={formatSeconds}
              onTake={handleTakeDose}
              onUndo={handleUndoDose}
            />

            {/* Medical Disclaimer Note (MED-9) */}
            <div className="p-4 rounded-[20px] bg-[#EADBCF]/20 border border-[#EADBCF]/30 text-center text-xs sm:text-sm text-[#6B5F58] leading-relaxed">
              {tCommon("disclaimer")}
            </div>
          </div>
        )}

        {/* TAB 2: FAMILY & CONTACTS (ELD-V3) */}
        {activeTab === "contacts" && (
          <div className="space-y-4 animate-in fade-in">
            <div className="bg-white rounded-[32px] p-6 sm:p-8 border border-[#EADBCF]/35 shadow-soft space-y-6">
              <div>
                <h2 className={`font-black text-[#2B2623] tracking-tight ${fontScale.title}`}>
                  {t("tabContacts")}
                </h2>
                <p className={`text-[#6B5F58] mt-1 ${fontScale.body}`}>
                  {t("callPrompt")}
                </p>
              </div>

              <div className="divide-y divide-[#EADBCF]/25">
                {contacts.length === 0 ? (
                  <div className="py-8 text-center text-stone-500">
                    {tCommon("loading")}
                  </div>
                ) : (
                  contacts.map((contact, idx) => (
                    <div
                      key={contact.id}
                      className="py-4.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className={`font-black text-stone-900 ${fontScale.medName}`}>
                            {contact.full_name}
                          </span>
                          {idx === 0 && (
                            <span className="px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 text-xs font-bold border border-red-200">
                              {t("primaryContactBadge")}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-stone-500 capitalize">
                          {t(`role_${contact.role}`)} • {contact.phone_e164}
                        </p>
                      </div>

                      {/* Communication Actions: Call, WhatsApp, SMS */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Tap to Call */}
                        <a
                          href={`tel:${contact.phone_e164}`}
                          className={`inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 text-white font-black shadow-md hover:bg-emerald-700 active:scale-[0.98] transition-all px-4 py-2.5 ${fontScale.button}`}
                          title={`${t("call")} ${contact.full_name}`}
                        >
                          <Phone className="w-5 h-5 fill-current shrink-0" />
                          <span>{t("call")}</span>
                        </a>

                        {/* WhatsApp */}
                        <a
                          href={`https://wa.me/${(contact.whatsapp_e164 || contact.phone_e164).replace(/[^\d]/g, "")}?text=${encodeURIComponent("Namaste! Thinking of you.")}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center justify-center gap-2 rounded-2xl bg-[#25D366] text-white font-black shadow-md hover:bg-[#128C7E] active:scale-[0.98] transition-all px-4 py-2.5 ${fontScale.button}`}
                          title={`${t("whatsapp")} ${contact.full_name}`}
                        >
                          <MessageSquare className="w-5 h-5 shrink-0" />
                          <span>{t("whatsapp")}</span>
                        </a>

                        {/* SMS */}
                        <a
                          href={`sms:${contact.phone_e164}?body=${encodeURIComponent("Namaste! Thinking of you.")}`}
                          className={`inline-flex items-center justify-center gap-2 rounded-2xl bg-stone-700 text-white font-bold shadow-md hover:bg-stone-800 active:scale-[0.98] transition-all px-4 py-2.5 ${fontScale.button}`}
                          title={`${t("sms")} ${contact.full_name}`}
                        >
                          <span>{t("sms")}</span>
                        </a>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Medicine Alarm Banner */}
      <MedicineAlarmBanner />
    </div>
  );
}

// Period Sub-Component
function PeriodCard({
  title,
  timeRange,
  icon: Icon,
  iconColor,
  bgColor,
  borderColor,
  doses,
  fontScale,
  t,
  undoTimeLeft,
  formatSeconds,
  onTake,
  onUndo,
}: {
  title: string;
  timeRange: string;
  icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
  bgColor: string;
  borderColor: string;
  doses: DoseItem[];
  fontScale: {
    title: string;
    time: string;
    medName: string;
    body: string;
    button: string;
  };
  t: (key: string) => string;
  undoTimeLeft: Record<string, number>;
  formatSeconds: (sec: number) => string;
  onTake: (id: string) => void;
  onUndo: (id: string) => void;
}) {
  return (
    <div className="rounded-[28px] p-5 sm:p-6 border border-[#EADBCF]/35 bg-white shadow-[0_20px_50px_-12px_rgba(90,50,30,0.06)] space-y-4">
      {/* Period Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-[16px] bg-[#FFF8F1] border border-[#EADBCF]/40 flex items-center justify-center shrink-0">
            <Icon className={`w-6 h-6 ${iconColor}`} />
          </div>
          <div>
            <h3 className={`font-black text-[#2B2623] tracking-tight ${fontScale.title}`}>{title}</h3>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B5F58] clock-face">{timeRange}</span>
          </div>
        </div>

        {doses.length > 0 && (
          <span className="text-xs font-extrabold px-3 py-1 rounded-full bg-[#FFF8F1] text-[#2B2623] border border-[#EADBCF]/35 clock-face">
            {doses.filter((d) => d.status === "taken").length} / {doses.length} {t("takenState")}
          </span>
        )}
      </div>

      {/* Doses List */}
      {doses.length === 0 ? (
        <p className="text-xs sm:text-sm text-[#8C7E77] font-medium italic py-2">
          {t("noMedicinesPeriod")}
        </p>
      ) : (
        <div className="space-y-3">
          {doses.map((dose) => {
            const isTaken = dose.status === "taken";
            const secondsLeft = undoTimeLeft[dose.id] ?? 0;
            const canUndo = isTaken && secondsLeft > 0;

            return (
              <div
                key={dose.id}
                className={`p-4 sm:p-5 rounded-[22px] border medical-transition flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isTaken
                    ? "border-[#B5472F]/30 bg-[#F9E1D9]/60"
                    : "border-[#EADBCF]/35 bg-[#FFF8F1]/35"
                }`}
                style={{
                  borderLeftWidth: dose.color_tag ? "6px" : undefined,
                  borderLeftColor: dose.color_tag || undefined,
                }}
              >
                {/* Medicine info */}
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-white text-[#2B2623] border border-[#EADBCF]/40 clock-face shrink-0">
                      {dose.scheduled_time.slice(0, 5)}
                    </span>
                    <h4 className={`text-[#2B2623] truncate ${fontScale.medName}`}>
                      {dose.medicine_name}
                    </h4>
                  </div>

                  <p className={`text-[#6B5F58] font-semibold break-words ${fontScale.body}`}>
                    {dose.dose_label}
                    {dose.instructions && ` • ${dose.instructions}`}
                  </p>
                </div>

                {/* State Button (Take / Taken / Undo) */}
                <div className="flex items-center gap-2 shrink-0">
                  {isTaken ? (
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <div className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#F9E1D9] text-[#B5472F] font-extrabold text-base border border-[#B5472F]/25">
                        <Check className="w-5 h-5 stroke-[3]" />
                        <span>{t("takenState")}</span>
                      </div>

                      {canUndo && (
                        <button
                          type="button"
                          onClick={() => onUndo(dose.id)}
                          className="px-4 py-3 rounded-full bg-white hover:bg-[#FFF8F1] text-[#2B2623] font-bold text-xs border border-[#EADBCF]/50 medical-transition"
                          title="Undo within 10 minutes"
                        >
                          {t("undo")} ({formatSeconds(secondsLeft)})
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onTake(dose.id)}
                      className={`w-full sm:w-auto flex items-center justify-center gap-2.5 rounded-full bg-[#B5472F] hover:bg-[#983823] active:scale-[0.98] text-white font-black shadow-[0_8px_22px_-4px_rgba(181,71,47,0.3)] medical-transition ${fontScale.button}`}
                      style={{ minHeight: "54px" }}
                    >
                      <Check className="w-6 h-6 stroke-[3]" />
                      <span>{t("takenButton")}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
