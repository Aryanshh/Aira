"use client";

import * as React from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertCircle,
  Bell,
  Calendar,
  Clock,
  Edit2,
  Package,
  Pause,
  Pill,
  Play,
  Plus,
  Sparkles,
  Square,
  StopCircle,
  Volume2,
} from "lucide-react";

import { useElder } from "@/components/elder-context";
import { emitLocalSync, setStateIfChanged, useLiveSync } from "@/lib/use-live-sync";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PrescriptionUploadModal } from "@/components/prescription-upload-modal";

interface Schedule {
  frequency: string;
  interval_n: number;
  days_of_week?: number[] | null;
  days_of_month?: number[] | null;
  times_of_day: string[];
  start_date: string;
  end_date?: string | null;
  effective_from: string;
  effective_to?: string | null;
}

interface Medicine {
  id: string;
  elder_id: string;
  name: string;
  strength?: string | null;
  form?: string | null;
  dose_amount: number;
  dose_unit: string;
  instructions?: string | null;
  color_tag?: string | null;
  as_needed: boolean;
  status: "active" | "paused" | "ended";
  stock_quantity: number;
  refill_threshold_days: number;
  days_remaining?: number | null;
  active_schedule?: Schedule | null;
}

export default function MedicinesListPage() {
  const t = useTranslations("medicines");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const { selectedElder, isLoading: elderLoading } = useElder();
  const elderId = selectedElder?.id;

  const [medicines, setMedicines] = React.useState<Medicine[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [showPrescriptionModal, setShowPrescriptionModal] = React.useState(false);

  const fetchMedicines = React.useCallback(async (silent = false) => {
    if (!elderId) return;
    if (!silent) {
      setLoading(true);
      setError("");
    }

    try {
      const res = await fetch(`/api/v1/elders/${elderId}/medicines`);
      if (res.ok) {
        const data: Medicine[] = await res.json();
        setStateIfChanged(setMedicines, data);
      } else if (!silent) {
        setError(t("fetchFailed"));
      }
    } catch {
      if (!silent) setError(t("fetchFailed"));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [elderId, t]);

  React.useEffect(() => {
    fetchMedicines(false);
  }, [fetchMedicines]);

  useLiveSync(
    () => {
      fetchMedicines(true);
    },
    {
      eventTypes: ["medicine_updated", "dose_updated", "profile_updated"],
      intervalMs: 5000,
      enabled: Boolean(elderId),
    }
  );

  const handlePauseResume = async (med: Medicine) => {
    if (!selectedElder) return;
    const action = med.status === "active" ? "pause" : "resume";
    try {
      const res = await fetch(
        `/api/v1/elders/${selectedElder.id}/medicines/${med.id}/${action}`,
        { method: "POST" }
      );
      if (res.ok) {
        emitLocalSync("medicine_updated", selectedElder.id);
        fetchMedicines(true);
      }
    } catch {
      // Ignored
    }
  };

  const handleTestAlarm = (med: Medicine) => {
    const scheduledTime = med.active_schedule?.times_of_day?.[0] || "08:00";
    window.dispatchEvent(
      new CustomEvent("aira:trigger-medicine-alarm", {
        detail: {
          id: med.id,
          medicine_name: med.name,
          dose_label: `${med.dose_amount} ${med.dose_unit}`,
          instructions: med.instructions,
          scheduled_time: scheduledTime,
          isTest: true,
        },
      })
    );
  };

  const handleEndMedicine = async (medId: string) => {
    if (!selectedElder) return;
    if (!confirm(t("confirmEndMedicine"))) return;

    try {
      const res = await fetch(
        `/api/v1/elders/${selectedElder.id}/medicines/${medId}/end`,
        { method: "POST" }
      );
      if (res.ok) {
        emitLocalSync("medicine_updated", selectedElder.id);
        fetchMedicines(true);
      }
    } catch {
      // Ignored
    }
  };

  const formatScheduleText = (med: Medicine): string => {
    if (med.as_needed) return t("asNeededLabel");
    if (!med.active_schedule) return t("noSchedule");

    const times = (med.active_schedule.times_of_day || []).join(", ") || "08:00";
    if (med.active_schedule.frequency === "daily") {
      return t("scheduleDaily", { times });
    }
    if (med.active_schedule.frequency === "weekly") {
      const daysMap: Record<number, string> = {
        1: t("mon"),
        2: t("tue"),
        3: t("wed"),
        4: t("thu"),
        5: t("fri"),
        6: t("sat"),
        7: t("sun"),
      };
      const days = (med.active_schedule.days_of_week || [])
        .map((d) => daysMap[d])
        .join(", ");
      return t("scheduleWeekly", { days, times });
    }
    if (med.active_schedule.frequency === "every_n_days") {
      return t("scheduleEveryNDays", { n: med.active_schedule.interval_n, times });
    }
    if (med.active_schedule.frequency === "monthly") {
      const dom = (med.active_schedule.days_of_month || []).join(", ");
      return t("scheduleMonthly", { days: dom, times });
    }
    return times;
  };

  if (elderLoading || (selectedElder && loading)) {
    return (
      <div className="flex items-center justify-center min-h-[300px]">
        <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!selectedElder) {
    return (
      <div className="max-w-xl mx-auto py-12 px-4 text-center">
        <h2 className="text-xl font-bold text-text-primary mb-2">
          {locale === "hi" ? "कोई बुजुर्ग चुना नहीं गया" : "No Elder Profile Selected"}
        </h2>
        <p className="text-text-secondary text-sm mb-6">
          {locale === "hi"
            ? "दवाएं प्रबंधित करने के लिए पहले एक बुजुर्ग का प्रोफाइल बनाएं।"
            : "Please create an elder profile to manage medicines."}
        </p>
        <Link href={`/${locale}/elders/new`}>
          <Button className="font-bold">
            {locale === "hi" ? "+ बुजुर्ग प्रोफाइल जोड़ें" : "+ Add Elder Profile"}
          </Button>
        </Link>
      </div>
    );
  }

  const canManage = selectedElder.is_owner || selectedElder.can_manage_medicines;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Disclaimer Notice (MED-9) */}
      <div className="p-3.5 rounded-[12px] bg-[#FFF6EC] border border-[#292524]/10 text-xs text-[#57534E] flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 text-[#78716C] shrink-0 mt-0.5" />
        <span>{tCommon("disclaimer")}</span>
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#78716C] mb-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF6900]" />
            <span>{locale === "hi" ? "दैनिक शेड्यूल व स्टॉक" : "Schedule & Inventory"}</span>
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#292524] tracking-[-0.02em]">
            {t("title", { name: selectedElder.preferred_name || selectedElder.full_name })}
          </h1>
          <p className="text-sm text-[#57534E] mt-1">{t("subtitle")}</p>
        </div>

        {canManage && (
          <div className="grid grid-cols-2 sm:flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setShowPrescriptionModal(true)}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 h-11 px-3 sm:px-4 rounded-[12px] bg-[#FFF0DF] border border-[#292524]/14 text-[#292524] hover:bg-[#F7E2CA]/60 font-bold text-xs sm:text-sm cream-transition active:scale-[0.98]"
            >
              <Sparkles className="w-4 h-4 text-[#FF6900] shrink-0" />
              <span className="truncate">{t("uploadPrescriptionButton")}</span>
            </button>

            <Link href={`/${locale}/medicines/new`} className="w-full sm:w-auto">
              <Button className="w-full sm:w-auto flex items-center justify-center gap-1.5 sm:gap-2 h-11 px-3 sm:px-5 font-bold text-xs sm:text-sm">
                <Plus className="w-4 h-4 shrink-0" />
                <span className="truncate">{t("addMedicineButton")}</span>
              </Button>
            </Link>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-[12px] bg-[#FEE2E2] border border-[#C62828]/20 text-[#C62828] text-sm font-medium">
          {error}
        </div>
      )}

      {/* Empty State */}
      {!loading && medicines.length === 0 && (
        <Card className="p-8 sm:p-12 text-center border-dashed border-[#292524]/20 rounded-[16px]">
          <div className="w-12 h-12 rounded-[12px] bg-[#F5D0FE]/60 text-[#292524] flex items-center justify-center mx-auto mb-3">
            <Pill className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-[#292524]">{t("noMedicinesTitle")}</h3>
          <p className="text-sm text-[#57534E] mt-1 max-w-sm mx-auto">
            {t("noMedicinesSubtitle")}
          </p>
          {canManage && (
            <div className="mt-5 flex items-center justify-center gap-2.5 sm:gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setShowPrescriptionModal(true)}
                className="inline-flex items-center gap-2 h-11 px-4 rounded-[12px] bg-[#FFF0DF] border border-[#292524]/14 text-[#292524] hover:bg-[#F7E2CA]/60 font-bold text-sm cream-transition active:scale-[0.98]"
              >
                <Sparkles className="w-4 h-4 text-[#FF6900]" />
                <span>{t("uploadPrescriptionButton")}</span>
              </button>

              <Link href={`/${locale}/medicines/new`}>
                <Button className="h-11 font-bold">{t("addFirstMedicineButton")}</Button>
              </Link>
            </div>
          )}
        </Card>
      )}

      {/* Medicines Cards List */}
      <div className="space-y-3.5">
        {medicines.map((med) => {
          const isLowStock =
            med.days_remaining !== null &&
            med.days_remaining !== undefined &&
            med.days_remaining <= med.refill_threshold_days;

          return (
            <Card
              key={med.id}
              className={`p-5 cream-transition ${
                med.status === "ended"
                  ? "opacity-55 border-[#292524]/10"
                  : med.status === "paused"
                  ? "border-[#B45309]/30 bg-[#FFF7ED]"
                  : "border-[#292524]/11 hover:border-[#292524]/25"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                {/* Medicine info */}
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-lg font-bold text-[#292524] tracking-tight">{med.name}</span>
                    {med.strength && (
                      <span className="px-2 py-0.5 rounded-[6px] text-xs font-semibold bg-[#F7E2CA]/70 text-[#292524] border border-[#292524]/10">
                        {med.strength}
                      </span>
                    )}

                    {/* Status Badge */}
                    {med.status === "paused" && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEF3C7] text-[#B45309] border border-[#B45309]/25">
                        {t("statusPaused")}
                      </span>
                    )}
                    {med.status === "ended" && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#EFE0CC] text-[#57534E]">
                        {t("statusEnded")}
                      </span>
                    )}

                    {/* Low Stock Badge (STK-4) */}
                    {isLowStock && med.status === "active" && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#FFF7ED] text-[#9F2D00] border border-[#FF6900]/30">
                        <AlertCircle className="w-3 h-3 text-[#FF6900]" />
                        <span>{t("lowStockBadge", { days: med.days_remaining })}</span>
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-[#57534E] flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#292524] shrink-0" />
                    <span>{formatScheduleText(med)}</span>
                  </p>

                  {/* Scheduled Alarms Pill Badges */}
                  {med.status === "active" && !med.as_needed && med.active_schedule?.times_of_day?.length ? (
                    <div className="flex items-center gap-1.5 flex-wrap pt-1">
                      <span className="text-[11px] font-bold text-[#78716C] flex items-center gap-1">
                        <Bell className="w-3.5 h-3.5 text-[#FF6900]" />
                        <span>{t("remindersLabel")}:</span>
                      </span>
                      {med.active_schedule.times_of_day.map((time) => (
                        <span
                          key={time}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[8px] text-[11px] font-bold bg-[#F5D0FE]/55 text-[#292524] border border-[#292524]/10 clock-face"
                        >
                          <Clock className="w-2.5 h-2.5" />
                          <span>{time}</span>
                          <span className="text-[9px] uppercase tracking-wider text-[#57534E] font-bold">• {t("alarmActiveBadge")}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {med.instructions && (
                    <p className="text-xs text-[#78716C] italic">
                      &quot;{med.instructions}&quot;
                    </p>
                  )}
                </div>

                {/* Stock Details & Actions */}
                <div className="flex items-center justify-between sm:justify-end gap-4 text-left sm:text-right pt-3 border-t border-[#292524]/10 sm:border-t-0 sm:pt-0 sm:border-l sm:border-[#292524]/10 sm:pl-5">
                  <Link
                    href={`/${locale}/medicines/${med.id}/stock`}
                    className="text-left sm:text-right group hover:opacity-80 cream-transition"
                    title={t("viewStockHistoryTooltip")}
                  >
                    <span className="text-xs text-[#78716C] block font-medium">
                      {t("stockRemaining")}
                    </span>
                    <span className="text-sm font-bold text-[#292524] clock-face">
                      {med.stock_quantity} {med.dose_unit}
                    </span>
                    {!med.as_needed && med.days_remaining !== null && (
                      <span className="text-xs text-[#57534E] block">
                        (~{med.days_remaining} {t("days")})
                      </span>
                    )}
                  </Link>

                  {/* Actions for Authorized Users */}
                  {canManage && med.status !== "ended" && (
                    <div className="flex items-center gap-1">
                      <Link
                        href={`/${locale}/medicines/${med.id}/edit`}
                        className="p-2 rounded-[10px] text-[#57534E] hover:text-[#292524] hover:bg-[#F7E2CA]/60 cream-transition"
                        title={t("editTooltip")}
                      >
                        <Edit2 className="w-4 h-4" />
                      </Link>

                      <button
                        type="button"
                        onClick={() => handlePauseResume(med)}
                        className="p-2 rounded-[10px] text-[#57534E] hover:text-[#292524] hover:bg-[#F7E2CA]/60 cream-transition"
                        title={med.status === "active" ? t("pauseTooltip") : t("resumeTooltip")}
                      >
                        {med.status === "active" ? (
                          <Pause className="w-4 h-4" />
                        ) : (
                          <Play className="w-4 h-4 text-[#15803D]" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleEndMedicine(med.id)}
                        className="p-2 rounded-[10px] text-[#57534E] hover:text-[#C62828] hover:bg-[#FEE2E2] cream-transition"
                        title={t("endTooltip")}
                      >
                        <StopCircle className="w-4 h-4" />
                      </button>

                      {/* Test Alarm Button */}
                      <button
                        type="button"
                        onClick={() => handleTestAlarm(med)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-bold bg-[#1C1917] text-[#FFF0DF] hover:bg-[#292524] cream-transition active:scale-95 ml-1"
                        title={t("testAlarmButton")}
                      >
                        <Volume2 className="w-3.5 h-3.5 text-[#EFABFB] shrink-0" />
                        <span className="hidden sm:inline">{t("testAlarmButton")}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* AI Prescription Upload & Verification Modal */}
      {selectedElder && (
        <PrescriptionUploadModal
          isOpen={showPrescriptionModal}
          onClose={() => setShowPrescriptionModal(false)}
          elderId={selectedElder.id}
          elderName={selectedElder.preferred_name || selectedElder.full_name}
          onSuccess={fetchMedicines}
        />
      )}
    </div>
  );
}
