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
      <div className="p-3.5 rounded-[18px] bg-[#EADBCF]/20 border border-[#EADBCF]/35 text-xs font-medium text-[#6B5F58] flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 text-[#6B5F58] shrink-0 mt-0.5" />
        <span>{tCommon("disclaimer")}</span>
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.16em] text-[#6B5F58] block mb-1">
            {locale === "hi" ? "दैनिक शेड्यूल व स्टॉक" : "SCHEDULE & INVENTORY"}
          </span>
          <h1 className="text-[28px] sm:text-[32px] font-black text-[#2B2623] tracking-tight">
            {t("title", { name: selectedElder.preferred_name || selectedElder.full_name })}
          </h1>
          <p className="text-sm font-medium text-[#6B5F58] mt-0.5">{t("subtitle")}</p>
        </div>

        {canManage && (
          <div className="grid grid-cols-2 sm:flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setShowPrescriptionModal(true)}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 h-11 px-3 sm:px-4 rounded-[16px] bg-white border border-[#EADBCF]/50 text-[#2B2623] hover:bg-[#EADBCF]/15 font-extrabold text-xs sm:text-sm medical-transition active:scale-[0.98]"
            >
              <Sparkles className="w-4 h-4 text-[#C62828] shrink-0" />
              <span className="truncate">{t("uploadPrescriptionButton")}</span>
            </button>

            <Link href={`/${locale}/medicines/new`} className="w-full sm:w-auto">
              <Button className="w-full sm:w-auto flex items-center justify-center gap-1.5 sm:gap-2 h-11 px-3 sm:px-5 font-extrabold text-xs sm:text-sm">
                <Plus className="w-4 h-4 shrink-0" />
                <span className="truncate">{t("addMedicineButton")}</span>
              </Button>
            </Link>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-[16px] bg-[#C62828]/10 border border-[#C62828]/25 text-[#C62828] text-sm font-bold">
          {error}
        </div>
      )}

      {/* Empty State */}
      {!loading && medicines.length === 0 && (
        <Card className="p-8 sm:p-12 text-center border-dashed border-[#EADBCF]/50 rounded-[32px]">
          <div className="w-14 h-14 rounded-[18px] bg-[#EADBCF]/25 text-[#2B2623] flex items-center justify-center mx-auto mb-3">
            <Pill className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-black text-[#2B2623]">{t("noMedicinesTitle")}</h3>
          <p className="text-sm text-[#6B5F58] mt-1 max-w-sm mx-auto">
            {t("noMedicinesSubtitle")}
          </p>
          {canManage && (
            <div className="mt-5 flex items-center justify-center gap-2.5 sm:gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setShowPrescriptionModal(true)}
                className="inline-flex items-center gap-2 h-11 px-4 rounded-[16px] bg-white border border-[#EADBCF]/50 text-[#2B2623] hover:bg-[#EADBCF]/15 font-extrabold text-sm medical-transition active:scale-[0.98]"
              >
                <Sparkles className="w-4 h-4 text-[#C62828]" />
                <span>{t("uploadPrescriptionButton")}</span>
              </button>

              <Link href={`/${locale}/medicines/new`}>
                <Button className="h-11 font-extrabold">{t("addFirstMedicineButton")}</Button>
              </Link>
            </div>
          )}
        </Card>
      )}

      {/* Secondary Feed Cards (24px Radius White Cards + 56px Icon Container + Trailing 40px Circle Action) */}
      <div className="space-y-3.5">
        {medicines.map((med) => {
          const isLowStock =
            med.days_remaining !== null &&
            med.days_remaining !== undefined &&
            med.days_remaining <= med.refill_threshold_days;

          return (
            <Card
              key={med.id}
              className={`rounded-[24px] p-4 sm:p-5 medical-transition ${
                med.status === "ended"
                  ? "opacity-55 border-[#EADBCF]/25"
                  : med.status === "paused"
                  ? "border-[#D97706]/30 bg-[#FEF3C7]/30"
                  : "border-[#EADBCF]/35 hover:border-[#EADBCF]"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 flex-1 min-w-0">
                  <div
                    className={`w-14 h-14 rounded-[18px] flex items-center justify-center shrink-0 ${
                      isLowStock && med.status === "active"
                        ? "bg-[#C62828]/10 text-[#C62828]"
                        : "bg-[#EADBCF]/20 text-[#2B2623]"
                    }`}
                  >
                    <Pill className="w-6 h-6" />
                  </div>

                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[18px] font-extrabold text-[#2B2623] tracking-tight">{med.name}</span>
                      {med.strength && (
                        <span className="px-2 py-0.5 rounded-[8px] text-xs font-bold bg-[#FFF8F1] text-[#2B2623] border border-[#EADBCF]/30">
                          {med.strength}
                        </span>
                      )}

                      {med.status === "paused" && (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#FEF3C7] text-[#D97706]">
                          {t("statusPaused")}
                        </span>
                      )}
                      {med.status === "ended" && (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#FFF8F1] text-[#6B5F58]">
                          {t("statusEnded")}
                        </span>
                      )}

                      {isLowStock && med.status === "active" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-[#C62828]/10 text-[#C62828]">
                          <AlertCircle className="w-3 h-3" />
                          <span>{t("lowStockBadge", { days: med.days_remaining })}</span>
                        </span>
                      )}
                    </div>

                    <p className="text-sm font-medium text-[#6B5F58] flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#2B2623] shrink-0" />
                      <span>{formatScheduleText(med)}</span>
                    </p>

                    {med.status === "active" && !med.as_needed && med.active_schedule?.times_of_day?.length ? (
                      <div className="flex items-center gap-1.5 flex-wrap pt-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B5F58] flex items-center gap-1">
                          <Bell className="w-3 h-3 text-[#C62828]" />
                          <span>{t("remindersLabel")}:</span>
                        </span>
                        {med.active_schedule.times_of_day.map((time) => (
                          <span
                            key={time}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FFF8F1] text-[#2B2623] border border-[#EADBCF]/40 clock-face"
                          >
                            <Clock className="w-2.5 h-2.5 text-[#C62828]" />
                            <span>{time}</span>
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {med.instructions && (
                      <p className="text-xs text-[#8C7E77] italic">
                        &quot;{med.instructions}&quot;
                      </p>
                    )}
                  </div>
                </div>

                {/* Stock & Circular Action Controls */}
                <div className="flex items-center justify-between sm:justify-end gap-4 text-left sm:text-right pt-3 border-t border-[#EADBCF]/25 sm:border-t-0 sm:pt-0 sm:border-l sm:border-[#EADBCF]/25 sm:pl-5">
                  <Link
                    href={`/${locale}/medicines/${med.id}/stock`}
                    className="text-left sm:text-right group hover:opacity-80 medical-transition"
                    title={t("viewStockHistoryTooltip")}
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B5F58] block">
                      {t("stockRemaining")}
                    </span>
                    <span className="text-sm font-black text-[#2B2623] clock-face">
                      {med.stock_quantity} {med.dose_unit}
                    </span>
                    {!med.as_needed && med.days_remaining !== null && (
                      <span className="text-xs text-[#6B5F58] block font-semibold">
                        (~{med.days_remaining} {t("days")})
                      </span>
                    )}
                  </Link>

                  {canManage && med.status !== "ended" && (
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/${locale}/medicines/${med.id}/edit`}
                        className="w-9 h-9 rounded-full border border-[#EADBCF]/40 inline-flex items-center justify-center text-[#6B5F58] hover:text-[#2B2623] hover:bg-[#FFF8F1] medical-transition"
                        title={t("editTooltip")}
                      >
                        <Edit2 className="w-4 h-4" />
                      </Link>

                      <button
                        type="button"
                        onClick={() => handlePauseResume(med)}
                        className="w-9 h-9 rounded-full border border-[#EADBCF]/40 inline-flex items-center justify-center text-[#6B5F58] hover:text-[#2B2623] hover:bg-[#FFF8F1] medical-transition"
                        title={med.status === "active" ? t("pauseTooltip") : t("resumeTooltip")}
                      >
                        {med.status === "active" ? (
                          <Pause className="w-4 h-4" />
                        ) : (
                          <Play className="w-4 h-4 text-[#B5472F]" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleEndMedicine(med.id)}
                        className="w-9 h-9 rounded-full border border-[#EADBCF]/40 inline-flex items-center justify-center text-[#6B5F58] hover:text-[#C62828] hover:border-[#C62828]/40 medical-transition"
                        title={t("endTooltip")}
                      >
                        <StopCircle className="w-4 h-4" />
                      </button>

                      {/* 40px Circular Trailing Action Button (Changes to Red on Hover) */}
                      <button
                        type="button"
                        onClick={() => handleTestAlarm(med)}
                        className="w-10 h-10 rounded-full border border-[#EADBCF]/50 bg-white text-[#2B2623] hover:bg-[#C62828] hover:text-white hover:border-[#C62828] inline-flex items-center justify-center medical-transition active:scale-95"
                        title={t("testAlarmButton")}
                      >
                        <Volume2 className="w-4 h-4" />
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
