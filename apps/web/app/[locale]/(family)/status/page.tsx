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
      {/* Header: 12px uppercase label + 30px Font-Black Name */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.16em] text-[#6B5F58] block mb-1">
            {locale === "hi" ? "दैनिक देखभाल सारांश" : "DAILY CARE OVERVIEW"}
          </span>
          <h1 className="text-[28px] sm:text-[32px] font-black text-[#2B2623] tracking-tight leading-tight">
            {t("title", { name: elderName })}
          </h1>
          <p className="text-xs sm:text-sm font-medium text-[#6B5F58] mt-0.5">{t("subtitle")}</p>
        </div>
      </div>

      {/* Horizontal Snap-Scrolling Category Selector (56x56 inactive squares / 160px active #2B2623 pill with 40px red value circle) */}
      <div className="flex items-center gap-3 overflow-x-auto snap-x no-scrollbar pb-1">
        {[
          {
            id: "day",
            label: t("tabDay"),
            value: `${daySummary?.adherence_pct ?? 100}%`,
            short: "24h",
          },
          {
            id: "week",
            label: t("tabWeek"),
            value: `${weekSummary?.overall_adherence_pct ?? 100}%`,
            short: "7d",
          },
          {
            id: "month",
            label: t("tabMonth"),
            value: `${monthSummary?.overall_adherence_pct ?? 100}%`,
            short: "30d",
          },
        ].map((tab) => {
          const active = viewMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setViewMode(tab.id as "day" | "week" | "month")}
              className={`snap-start shrink-0 medical-transition flex items-center ${
                active
                  ? "min-w-[160px] h-14 px-2.5 rounded-full bg-[#2B2623] text-white gap-3 shadow-soft"
                  : "w-14 h-14 rounded-[16px] bg-white border border-[#EADBCF]/35 text-[#2B2623] justify-center hover:border-[#EADBCF]"
              }`}
              aria-pressed={active}
            >
              {active ? (
                <>
                  <span className="w-10 h-10 rounded-full bg-[#C62828] text-white flex items-center justify-center text-xs font-black clock-face shrink-0">
                    {tab.value}
                  </span>
                  <div className="text-left pr-2 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#EADBCF] block leading-none">
                      {tab.short}
                    </span>
                    <span className="text-sm font-black text-white block truncate mt-0.5">
                      {tab.label}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center justify-center leading-tight">
                  <span className="text-[10px] font-bold uppercase text-[#6B5F58]">{tab.short}</span>
                  <span className="text-xs font-black text-[#2B2623] truncate max-w-[46px]">{tab.label}</span>
                </div>
              )}
            </button>
          );
        })}

        <Link
          href={`/${locale}/medicines`}
          className="snap-start shrink-0 w-14 h-14 rounded-[16px] bg-white border border-[#EADBCF]/35 flex flex-col items-center justify-center text-[#2B2623] hover:border-[#EADBCF] medical-transition"
          title={t("manageMedicinesLink")}
        >
          <Pill className="w-5 h-5 text-[#2B2623]" />
          <span className="text-[9px] font-bold uppercase text-[#6B5F58] mt-0.5">Meds</span>
        </Link>
      </div>

      {/* Missed Medicine Highlights Callout (STA-4) */}
      {weekSummary && weekSummary.missed_highlights.length > 0 && (
        <div className="p-4 rounded-[24px] bg-white border border-[#C62828]/25 shadow-soft flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-[#C62828]/10 text-[#C62828] flex items-center justify-center shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="text-xs sm:text-sm">
            <h3 className="font-black text-[#2B2623]">{t("missedHighlightsTitle")}</h3>
            <p className="text-[#6B5F58] font-medium mt-0.5">
              {t("missedHighlightsDesc", {
                highlights: weekSummary.missed_highlights.join(", "),
              })}
            </p>
          </div>
        </div>
      )}

      {/* VIEW: DAY SUMMARY — 40px Hero Feature Card with Top-Right Blob + Nested 2-Column Bento Cards */}
      {viewMode === "day" && daySummary && (() => {
        const totalScheduled = daySummary.total_scheduled ?? 0;
        const takenCount = daySummary.taken_count ?? 0;
        const missedCount = daySummary.missed_count ?? 0;
        const leftCount = Math.max(0, totalScheduled - takenCount - missedCount);
        const adherencePct = daySummary.adherence_pct ?? 100;
        const state = daySummary.state || (totalScheduled > 0 && takenCount >= totalScheduled ? "all_taken" : "in_progress");

        return (
          <div className="space-y-6">
            <div className="medical-hero-card p-6 sm:p-8">
              {/* Top-Right Semi-Transparent Sage Blob (#EADBCF/20) */}
              <div
                aria-hidden="true"
                className="absolute -top-10 -right-10 w-44 h-44 rounded-full bg-[#EADBCF]/25 pointer-events-none"
              />

              <div className="relative z-10 space-y-6">
                {/* Hero Header Row: 64x64 Square Icon Holder + Status Title + Donut Ring */}
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-16 h-16 rounded-[20px] bg-[#FFF8F1] border border-[#EADBCF]/40 flex items-center justify-center text-3xl shrink-0">
                      {state === "all_taken" ? "💚" : state === "has_missed" ? "🩺" : "💊"}
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#6B5F58] block">
                        {locale === "hi" ? "आज की दवा प्रगति" : "TODAY'S ADHERENCE"}
                      </span>
                      <h2 className="text-[20px] sm:text-2xl font-black text-[#2B2623] tracking-tight leading-snug">
                        {state === "all_taken" && t("allDoneTitle")}
                        {state === "in_progress" && t("inProgressTitle")}
                        {state === "has_missed" && t("hasMissedTitle")}
                        {state === "no_doses" && t("noDosesScheduledToday")}
                      </h2>
                    </div>
                  </div>

                  {/* Compact Progress Ring */}
                  <div className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 flex items-center justify-center">
                    <svg className="w-full h-full transform -rotate-90" viewBox="0 0 120 120">
                      <circle cx="60" cy="60" r="48" className="stroke-[#EADBCF]/30 fill-none stroke-[10]" />
                      <circle
                        cx="60"
                        cy="60"
                        r="48"
                        strokeDasharray={301.6}
                        strokeDashoffset={301.6 - (301.6 * (adherencePct || 0)) / 100}
                        className={`fill-none stroke-[10] transition-all duration-500 ease-out ${
                          state === "has_missed"
                            ? "stroke-[#C62828]"
                            : state === "all_taken"
                            ? "stroke-[#B5472F]"
                            : "stroke-[#2B2623]"
                        }`}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="absolute clock-face text-lg sm:text-xl font-black text-[#2B2623]">
                      {adherencePct}%
                    </span>
                  </div>
                </div>

                {/* Nested 2-Column Bento Metric Card Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="bento-metric-card p-3 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#C62828]/10 text-[#C62828] flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B5F58] block">
                        {locale === "hi" ? "पूर्ण खुराक" : "COMPLETED DOSES"}
                      </span>
                      <p className="text-[14px] font-bold text-[#2B2623] clock-face truncate">
                        {t("takenDosesCount", { taken: takenCount, total: totalScheduled })}
                      </p>
                    </div>
                  </div>

                  <div className="bento-metric-card p-3 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#C62828]/10 text-[#C62828] flex items-center justify-center shrink-0">
                      {missedCount > 0 ? <AlertTriangle className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B5F58] block">
                        {missedCount > 0 ? (locale === "hi" ? "छूट गई" : "ATTENTION NEEDED") : (locale === "hi" ? "बाकी खुराक" : "REMAINING TODAY")}
                      </span>
                      <p className="text-[14px] font-bold text-[#2B2623] truncate">
                        {missedCount > 0
                          ? t("missedDosesCount", { count: missedCount })
                          : state === "all_taken"
                          ? t("allDoneBadge")
                          : t("remainingDosesCount", { count: leftCount })}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Bottom Info Box (#EADBCF/20) */}
                <div className="p-3.5 sm:p-4 rounded-[20px] bg-[#EADBCF]/20 border border-[#EADBCF]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#6B5F58]">
                  <span className="leading-relaxed font-medium">{t("privacyHonestStatusNotice")}</span>
                  <Link
                    href={`/${locale}/medicines`}
                    className="inline-flex items-center gap-1 text-[#C62828] font-extrabold hover:underline shrink-0"
                  >
                    <span>{t("manageMedicinesLink")}</span>
                    <span>&rarr;</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW: WEEK SUMMARY (STA-2) */}
      {viewMode === "week" && weekSummary && (
        <div className="space-y-4 sm:space-y-6">
          <Card className="rounded-[32px] p-5 sm:p-7">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#6B5F58]">
                  {t("weekOverviewTitle")}
                </span>
                <h2 className="text-xl font-black text-[#2B2623] mt-0.5 tracking-tight">
                  {t("weekOverallAdherence", {
                    pct: (weekSummary.total_scheduled ?? 0) > 0 ? (weekSummary.overall_adherence_pct ?? 0) : 0,
                  })}
                </h2>
              </div>
              <div className="text-left sm:text-right text-xs font-bold text-[#6B5F58] clock-face">
                <span>
                  {weekSummary.total_taken ?? 0} / {weekSummary.total_scheduled ?? 0} {t("dosesTakenTotal")}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 sm:gap-2.5">
              {(weekSummary.days || []).map((day) => {
                const dayDate = new Date(day.date + "T00:00:00");
                const dayName = dayDate.toLocaleDateString(locale, { weekday: "short" });
                const dayNum = dayDate.getDate();

                let chipColor = "bg-[#FFF8F1]/60 text-[#6B5F58] border-[#EADBCF]/30";
                let dotColor = "bg-[#EADBCF]";

                if (day.total_scheduled > 0) {
                  if (day.state === "all_taken") {
                    chipColor = "bg-[#F9E1D9] border-[#B5472F]/25 text-[#B5472F]";
                    dotColor = "bg-[#B5472F]";
                  } else if (day.state === "has_missed") {
                    chipColor = "bg-[#C62828]/10 border-[#C62828]/25 text-[#C62828]";
                    dotColor = "bg-[#C62828]";
                  } else {
                    chipColor = "bg-[#2B2623] border-[#2B2623] text-white";
                    dotColor = "bg-[#C62828]";
                  }
                }

                return (
                  <div
                    key={day.date}
                    className={`p-1.5 sm:p-3 rounded-[16px] border flex flex-col items-center justify-center text-center medical-transition min-w-0 overflow-hidden ${chipColor}`}
                  >
                    <span className="text-[10px] sm:text-xs font-bold truncate w-full">{dayName}</span>
                    <span className="text-sm sm:text-lg font-black my-0.5 sm:my-1 clock-face">{dayNum}</span>
                    <div className="flex items-center justify-center gap-1 w-full">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                      <span className="text-[9px] sm:text-xs font-extrabold truncate leading-none clock-face">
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
          <Card className="rounded-[32px] p-5 sm:p-7">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#6B5F58]">
                  {t("monthOverviewTitle")}
                </span>
                <h2 className="text-xl font-black text-[#2B2623] mt-0.5 tracking-tight">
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
                  className="p-2 rounded-[12px] border border-[#EADBCF]/40 hover:bg-[#FFF8F1] medical-transition"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4 text-[#2B2623]" />
                </button>
                <span className="text-sm font-black text-[#2B2623] px-3 py-1 rounded-full bg-[#EADBCF]/25 clock-face">
                  {monthSummary.total_scheduled > 0 ? `${monthSummary.overall_adherence_pct}%` : "—"}
                </span>
                <button
                  type="button"
                  onClick={() => changeMonth(1)}
                  className="p-2 rounded-[12px] border border-[#EADBCF]/40 hover:bg-[#FFF8F1] medical-transition"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4 text-[#2B2623]" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {(monthSummary.days || []).map((day) => {
                const dayNum = parseInt(day.date.split("-")[2], 10);
                const hasDoses = day.total_scheduled > 0;

                return (
                  <div
                    key={day.date}
                    className={`h-12 sm:h-16 p-1 sm:p-2 rounded-[14px] border flex flex-col justify-between medical-transition min-w-0 overflow-hidden ${
                      hasDoses
                        ? day.state === "all_taken"
                          ? "bg-[#F9E1D9] border-[#B5472F]/25"
                          : day.state === "has_missed"
                          ? "bg-[#C62828]/10 border-[#C62828]/25"
                          : "bg-[#FFF8F1]/60 border-[#EADBCF]/40"
                        : "bg-white border-[#EADBCF]/20 opacity-55"
                    }`}
                  >
                    <span className="text-[11px] sm:text-xs font-extrabold text-[#2B2623] clock-face">{dayNum}</span>
                    {hasDoses && (
                      <div className="text-right overflow-hidden">
                        <span
                          className={`text-[9px] sm:text-2xs font-black truncate block clock-face ${
                            day.state === "all_taken"
                              ? "text-[#B5472F]"
                              : day.state === "has_missed"
                              ? "text-[#C62828]"
                              : "text-[#6B5F58]"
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
