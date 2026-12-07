"use client";

import * as React from "react";
import { useLocale } from "next-intl";
import { Cpu, WifiOff } from "lucide-react";

import { useElder } from "@/components/elder-context";
import { setStateIfChanged, useLiveSync } from "@/lib/use-live-sync";

interface DeviceStatus {
  elder_id: string;
  is_live: boolean;
  last_seen_at: string | null;
  seconds_ago: number | null;
  device_label: string | null;
}

export function DeviceLiveBadge() {
  const { selectedElder } = useElder();
  const elderId = selectedElder?.id;
  const locale = useLocale();
  const [status, setStatus] = React.useState<DeviceStatus | null>(null);

  const fetchStatus = React.useCallback(async () => {
    if (!elderId) {
      setStatus(null);
      return;
    }
    try {
      const res = await fetch(`/api/v1/elders/${elderId}/device-status`);
      if (res.ok) {
        const data: DeviceStatus = await res.json();
        setStateIfChanged<DeviceStatus | null>(setStatus, data);
      }
    } catch {
      // Ignore background transient
    }
  }, [elderId]);

  React.useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  useLiveSync(fetchStatus, {
    eventTypes: ["device_status", "dose_updated", "sos_updated", "profile_updated"],
    intervalMs: 10000,
    enabled: Boolean(elderId),
  });

  if (!elderId) return null;

  const isLive = Boolean(status?.is_live);
  const shortLabel = isLive
    ? locale === "hi"
      ? "लाइव"
      : "Live"
    : locale === "hi"
    ? "ऑफ़"
    : "Off";
  const label = isLive
    ? locale === "hi"
      ? "AIRA लाइव"
      : "AIRA Pi Live"
    : locale === "hi"
    ? "AIRA ऑफ़लाइन"
    : "AIRA Offline";

  const tooltip = isLive
    ? locale === "hi"
      ? `${status?.device_label || "AIRA डिवाइस"} अभी ऑनलाइन है (${status?.seconds_ago ?? 0}s पहले)`
      : `${status?.device_label || "AIRA Hardware"} is live (${status?.seconds_ago ?? 0}s ago)`
    : status?.last_seen_at
    ? locale === "hi"
      ? `अंतिम बार ऑनलाइन: ${new Date(status.last_seen_at).toLocaleString()}`
      : `Last seen: ${new Date(status.last_seen_at).toLocaleString()}`
    : locale === "hi"
    ? "AIRA डिवाइस अभी कनेक्ट नहीं हुआ है"
    : "AIRA hardware has not connected yet";

  return (
    <div
      title={tooltip}
      className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 h-8 sm:h-9 rounded-full text-[11px] sm:text-xs font-bold border cream-transition shrink-0 ${
        isLive
          ? "bg-[#1C1917] text-[#FFF0DF] border-[#1C1917]"
          : "bg-[#FFF0DF] text-[#57534E] border-[#292524]/12"
      }`}
    >
      {isLive ? (
        <>
          <span className="w-2 h-2 rounded-full bg-[#52F5A5] animate-pulse shrink-0" />
          <Cpu className="w-3.5 h-3.5 shrink-0 hidden md:inline text-[#EFABFB]" />
          <span className="sm:hidden">{shortLabel}</span>
          <span className="hidden sm:inline">{label}</span>
        </>
      ) : (
        <>
          <WifiOff className="w-3 h-3 shrink-0 text-[#78716C]" />
          <span className="sm:hidden">{shortLabel}</span>
          <span className="hidden sm:inline">{label}</span>
        </>
      )}
    </div>
  );
}
