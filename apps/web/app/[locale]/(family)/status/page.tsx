"use client";

import * as React from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  Pill,
  Sparkles,
} from "lucide-react";

import { useElder } from "@/components/elder-context";
import { setStateIfChanged, useLiveSync } from "@/lib/use-live-sync";
import { AiraLogo } from "@/components/aira-logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface DaySummary {
  elder_id: string;
  date: string;
  total_scheduled: number;
  taken_count: number;
  missed_count: number;
  skipped_count: number;
  adherence_pct: number;
  state: "all_taken" | "in_progress" | "has_missed" | "no_doses";
  missed_medicine_names: string[];
}

interface WeekSummary {
  elder_id: string;
  week_start: string;
  week_end: string;
  overall_adherence_pct: number;
  total_scheduled: number;
  total_taken: number;
  total_missed: number;
  days: DaySummary[];
  missed_highlights: string[];
}

interface MonthSummary {
  elder_id: string;
  year: number;
  month: number;
  overall_adherence_pct: number;
  total_scheduled: number;
  total_taken: number;
  total_missed: number;
  days: DaySummary[];
}

export default function StatusDashboardPage() {
  const t = useTranslations("status");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const { selectedElder, isLoading: elderLoading } = useElder();

  const [viewMode, setViewMode] = React.useState<"day" | "week" | "month">("day");

  // Day state
  const [daySummary, setDaySummary] = React.useState<DaySummary | null>(null);

  // Week state
  const [weekSummary, setWeekSummary] = React.useState<WeekSummary | null>(null);

  // Month state
  const [currentYear, setCurrentYear] = React.useState(new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = React.useState(new Date().getMonth() + 1);
  const [monthSummary, setMonthSummary] = React.useState<MonthSummary | null>(null);

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const elderId = selectedElder?.id;

  const fetchDayData = React.useCallback(async () => {
    if (!elderId) return;
    try {
      const res = await fetch(`/api/v1/elders/${elderId}/status/day`);
      if (res.ok) {
        setStateIfChanged(setDaySummary, await res.json());
      }
    } catch {
      // Ignored
    }
  }, [elderId]);

  const fetchWeekData = React.useCallback(async () => {
    if (!elderId) return;
    try {
      const res = await fetch(`/api/v1/elders/${elderId}/status/week`);
      if (res.ok) {
        setStateIfChanged(setWeekSummary, await res.json());
      }
    } catch {
      // Ignored
    }
  }, [elderId]);

  const fetchMonthData = React.useCallback(async () => {
    if (!elderId) return;
    try {
      const res = await fetch(
        `/api/v1/elders/${elderId}/status/month?year=${currentYear}&month=${currentMonth}`
      );
      if (res.ok) {
        setStateIfChanged(setMonthSummary, await res.json());
      }
    } catch {
      // Ignored
    }
  }, [elderId, currentYear, currentMonth]);

  React.useEffect(() => {
    if (!elderId) return;
    setLoading(true);
    Promise.all([fetchDayData(), fetchWeekData(), fetchMonthData()]).finally(() => {
      setLoading(false);
    });
  }, [elderId, fetchDayData, fetchWeekData, fetchMonthData]);

  useLiveSync(
    () => {
      fetchDayData();
      fetchWeekData();
      fetchMonthData();
    },
    {
      eventTypes: ["dose_updated", "medicine_updated", "profile_updated"],
      intervalMs: 5000,
      enabled: Boolean(elderId),
    }
  );

  const changeMonth = (delta: number) => {
    let nextMonth = currentMonth + delta;
    let nextYear = currentYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setCurrentMonth(nextMonth);
    setCurrentYear(nextYear);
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
        <AiraLogo size="lg" className="mx-auto mb-4" />
        <h2 className="text-2xl font-bold text-text-primary mb-2">
          {locale === "hi" ? "AIRA Care में आपका स्वागत है" : "Welcome to AIRA Care"}
        </h2>
        <p className="text-text-secondary text-sm mb-6 max-w-md mx-auto">
          {locale === "hi"
            ? "शुरू करने के लिए, अपने प्रियजन या बुजुर्ग का प्रोफाइल बनाएं।"
            : "To get started, set up a profile for your loved one or older adult."}
        </p>
        <Link href={`/${locale}/elders/new`}>
          <Button size="lg" className="inline-flex items-center gap-2 font-bold">
            <span>+</span>
            <span>{locale === "hi" ? "पहला बुजुर्ग प्रोफाइल जोड़ें" : "Add First Elder Profile"}</span>
          </Button>
        </Link>
      </div>
    );
  }

  const elderName = selectedElder.preferred_name || selectedElder.full_name;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header & View Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#78716C] mb-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF6900]" />
            <span>{locale === "hi" ? "दैनिक देखभाल सारांश" : "Care Overview"}</span>
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#292524] tracking-[-0.02em] leading-tight">
            {t("title", { name: elderName })}
          </h1>
          <p className="text-xs sm:text-sm text-[#57534E] mt-1">{t("subtitle")}</p>
        </div>

        {/* Day / Week / Month Hairline Segmented Control */}
        <div className="inline-flex w-full sm:w-auto p-1 bg-[#F7E2CA]/75 rounded-[12px] border border-[#292524]/10">
          {[
            { id: "day", label: t("tabDay") },
            { id: "week", label: t("tabWeek") },
            { id: "month", label: t("tabMonth") },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setViewMode(tab.id as any)}
              className={`flex-1 sm:flex-none px-4 py-1.5 rounded-[9px] text-xs sm:text-sm font-bold cream-transition ${
                viewMode === tab.id
                  ? "bg-[#1C1917] text-[#FFF0DF]"
                  : "text-[#57534E] hover:text-[#292524]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Missed Medicine Highlights Callout (STA-4) */}
      {weekSummary && weekSummary.missed_highlights.length > 0 && (
        <div className="p-4 rounded-[16px] bg-[#FFF7ED] border border-[#FF6900]/25 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-[#FF6900] shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm">
            <h3 className="font-bold text-[#292524]">{t("missedHighlightsTitle")}</h3>
            <p className="text-[#57534E] mt-0.5">
              {t("missedHighlightsDesc", {
                highlights: weekSummary.missed_highlights.join(", "),
              })}
            </p>
          </div>
        </div>
      )}

      {/* VIEW: DAY SUMMARY (STA-1) — Signature Violet Cream Island Hero Card */}
      {viewMode === "day" && daySummary && (() => {
        const totalScheduled = daySummary.total_scheduled ?? 0;
        const takenCount = daySummary.taken_count ?? 0;
        const missedCount = daySummary.missed_count ?? 0;
        const leftCount = Math.max(0, totalScheduled - takenCount - missedCount);
        const adherencePct = daySummary.adherence_pct ?? 100;
        const state = daySummary.state || (totalScheduled > 0 && takenCount >= totalScheduled ? "all_taken" : "in_progress");

        return (
          <div className="space-y-6">
            {/* Soft Lilac Aura Wrapper */}
            <div className="relative">
              <div
                className="absolute -inset-3 rounded-[24px] pointer-events-none opacity-55 blur-2xl"
                style={{
                  background: "radial-gradient(circle, rgba(245, 208, 254, 0.75) 0%, rgba(255, 240, 223, 0) 72%)",
                }}
              />

              <div className="relative cream-island-device p-4 sm:p-8">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 sm:gap-6">
                  {/* Left: Adherence Ring & Headline */}
                  <div className="flex items-center gap-4 sm:gap-7 w-full sm:w-auto min-w-0">
                    <div className="relative w-20 h-20 sm:w-32 sm:h-32 shrink-0 flex items-center justify-center">
                      <svg className="w-full h-full transform -rotate-90" viewBox="0 0 120 120">
                        <circle
                          cx="60"
                          cy="60"
                          r="48"
                          className="stroke-[#FFF0DF]/20 fill-none stroke-[8]"
                        />
                        <circle
                          cx="60"
                          cy="60"
                          r="48"
                          strokeDasharray={301.6}
                          strokeDashoffset={301.6 - (301.6 * (adherencePct || 0)) / 100}
                          className={`fill-none stroke-[8] transition-all duration-700 ease-out ${
                            state === "all_taken"
                              ? "stroke-[#52F5A5]"
                              : state === "has_missed"
                              ? "stroke-[#FF8904]"
                              : "stroke-[#EFABFB]"
                          }`}
                          strokeLinecap="round"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-1 text-center pointer-events-none select-none">
                        <span className="clock-face text-2xl sm:text-3xl font-bold text-[#FFF0DF] leading-none">
                          {adherencePct}%
                        </span>
                        <span
                          className="text-[9px] sm:text-[11px] font-semibold text-[#FFF0DF]/75 mt-1 truncate max-w-[84px]"
                          title={t("adherenceLabel")}
                        >
                          {t("adherenceLabel")}
                        </span>
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <h2 className="text-xl sm:text-2xl font-bold text-[#FFF0DF] tracking-tight leading-tight">
                        {state === "all_taken" && t("allDoneTitle")}
                        {state === "in_progress" && t("inProgressTitle")}
                        {state === "has_missed" && t("hasMissedTitle")}
                        {state === "no_doses" && t("noDosesScheduledToday")}
                      </h2>
                      <p className="text-xs sm:text-sm text-[#FFF0DF]/80">
                        {t("takenDosesCount", {
                          taken: takenCount,
                          total: totalScheduled,
                        })}
                      </p>

                      {/* State Glass Pill */}
                      <div className="pt-1">
                        {state === "all_taken" && (
                          <div className="glass-island inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-[#52F5A5]">
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>{t("allDoneBadge")}</span>
                          </div>
                        )}
                        {state === "has_missed" && (
                          <div className="glass-island inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-[#FFEDD4]">
                            <AlertTriangle className="w-3.5 h-3.5 text-[#FF8904]" />
                            <span>{t("missedDosesCount", { count: missedCount })}</span>
                          </div>
                        )}
                        {state === "in_progress" && (
                          <div className="glass-island inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-[#FFF0DF]">
                            <Clock className="w-3.5 h-3.5 text-[#EFABFB]" />
                            <span>
                              {t("remainingDosesCount", {
                                count: Math.max(0, totalScheduled - takenCount),
                              })}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Base Frosted-Glass Footer Bar */}
                <div className="mt-6 glass-island rounded-[12px] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#FFF0DF]/80">
                  <span className="leading-relaxed">{t("privacyHonestStatusNotice")}</span>
                  <Link
                    href={`/${locale}/medicines`}
                    className="inline-flex items-center gap-1 font-bold text-[#FFF0DF] hover:text-[#EFABFB] shrink-0 cream-transition"
                  >
                    <span>{t("manageMedicinesLink")}</span>
                    <span>&rarr;</span>
                  </Link>
                </div>
              </div>
            </div>

            {/* Flat Transparent 3-Metric Row on Cream (Zero Chrome) */}
            <div className="grid grid-cols-3 gap-4 py-4 border-y border-[#292524]/10 text-center">
              <div className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#78716C] block">
                  {locale === "hi" ? "कुल खुराक" : "Scheduled"}
                </span>
                <span className="text-2xl sm:text-3xl font-bold text-[#292524] clock-face">
                  {totalScheduled}
                </span>
              </div>
              <div className="space-y-1 border-x border-[#292524]/10">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#78716C] block">
                  {locale === "hi" ? "ली गई" : "Completed"}
                </span>
                <span className="text-2xl sm:text-3xl font-bold text-[#15803D] clock-face">
                  {takenCount}
                </span>
              </div>
              <div className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#78716C] block">
                  {missedCount > 0 ? (locale === "hi" ? "छूट गई" : "Missed") : (locale === "hi" ? "बाकी" : "Remaining")}
                </span>
                <span className={`text-2xl sm:text-3xl font-bold clock-face ${missedCount > 0 ? "text-[#C62828]" : "text-[#292524]"}`}>
                  {missedCount > 0 ? missedCount : leftCount}
                </span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW: WEEK SUMMARY (STA-2) */}
      {viewMode === "week" && weekSummary && (
        <div className="space-y-4 sm:space-y-6">
          <Card className="p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#78716C]">
                  {t("weekOverviewTitle")}
                </span>
                <h2 className="text-xl font-bold text-[#292524] mt-0.5 tracking-tight">
                  {t("weekOverallAdherence", {
                    pct: (weekSummary.total_scheduled ?? 0) > 0 ? (weekSummary.overall_adherence_pct ?? 0) : 0,
                  })}
                </h2>
              </div>
              <div className="text-left sm:text-right text-xs font-semibold text-[#57534E] clock-face">
                <span>
                  {weekSummary.total_taken ?? 0} / {weekSummary.total_scheduled ?? 0} {t("dosesTakenTotal")}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5">
              {(weekSummary.days || []).map((day) => {
                const dayDate = new Date(day.date + "T00:00:00");
                const dayName = dayDate.toLocaleDateString(locale, { weekday: "short" });
                const dayNum = dayDate.getDate();

                let chipColor = "bg-[#FFF6EC] text-[#57534E] border-[#292524]/10";
                let dotColor = "bg-[#78716C]/40";

                if (day.total_scheduled > 0) {
                  if (day.state === "all_taken") {
                    chipColor = "bg-[#DCFCE7]/70 border-[#15803D]/25 text-[#15803D]";
                    dotColor = "bg-[#15803D]";
                  } else if (day.state === "has_missed") {
                    chipColor = "bg-[#FEE2E2]/70 border-[#C62828]/25 text-[#C62828]";
                    dotColor = "bg-[#C62828]";
                  } else {
                    chipColor = "bg-[#F5D0FE]/45 border-[#292524]/15 text-[#292524]";
                    dotColor = "bg-[#4830A8]";
                  }
                }

                return (
                  <div
                    key={day.date}
                    className={`p-1.5 sm:p-3 rounded-[12px] border flex flex-col items-center justify-center text-center cream-transition min-w-0 overflow-hidden ${chipColor}`}
                  >
                    <span className="text-[10px] sm:text-xs font-semibold truncate w-full">{dayName}</span>
                    <span className="text-sm sm:text-lg font-bold my-0.5 sm:my-1 clock-face">{dayNum}</span>
                    <div className="flex items-center justify-center gap-1 w-full">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                      <span className="text-[9px] sm:text-xs font-bold truncate leading-none clock-face">
                        {day.total_scheduled > 0 ? `${day.adherence_pct}%` : "—"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {/* VIEW: MONTH CALENDAR (STA-3) */}
      {viewMode === "month" && monthSummary && (
        <div className="space-y-4 sm:space-y-6">
          <Card className="p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#78716C]">
                  {t("monthOverviewTitle")}
                </span>
                <h2 className="text-xl font-bold text-[#292524] mt-0.5 tracking-tight">
                  {new Date(currentYear, currentMonth - 1).toLocaleDateString(locale, {
                    month: "long",
                    year: "numeric",
                  })}
                </h2>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => changeMonth(-1)}
                  className="p-2 rounded-[10px] border border-[#292524]/12 hover:bg-[#F7E2CA]/60 cream-transition"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4 text-[#292524]" />
                </button>
                <span className="text-sm font-bold text-[#292524] px-2.5 py-1 rounded-full bg-[#F5D0FE]/60 clock-face">
                  {monthSummary.total_scheduled > 0 ? `${monthSummary.overall_adherence_pct}%` : "—"}
                </span>
                <button
                  type="button"
                  onClick={() => changeMonth(1)}
                  className="p-2 rounded-[10px] border border-[#292524]/12 hover:bg-[#F7E2CA]/60 cream-transition"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4 text-[#292524]" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {(monthSummary.days || []).map((day) => {
                const dayNum = parseInt(day.date.split("-")[2], 10);
                const hasDoses = day.total_scheduled > 0;

                return (
                  <div
                    key={day.date}
                    className={`h-12 sm:h-16 p-1.5 sm:p-2 rounded-[12px] border flex flex-col justify-between cream-transition min-w-0 overflow-hidden ${
                      hasDoses
                        ? day.state === "all_taken"
                          ? "bg-[#DCFCE7]/70 border-[#15803D]/25"
                          : day.state === "has_missed"
                          ? "bg-[#FEE2E2]/70 border-[#C62828]/25"
                          : "bg-[#FFF6EC] border-[#292524]/12"
                        : "bg-[#FFF0DF] border-[#292524]/[0.06] opacity-50"
                    }`}
                  >
                    <span className="text-[11px] sm:text-xs font-bold text-[#292524] clock-face">{dayNum}</span>
                    {hasDoses && (
                      <div className="text-right overflow-hidden">
                        <span
                          className={`text-[9px] sm:text-2xs font-bold truncate block clock-face ${
                            day.state === "all_taken"
                              ? "text-[#15803D]"
                              : day.state === "has_missed"
                              ? "text-[#C62828]"
                              : "text-[#57534E]"
                          }`}
                        >
                          {day.adherence_pct}%
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
