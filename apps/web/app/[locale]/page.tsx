"use client";

import * as React from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  Clock,
  Eye,
  Heart,
  Languages,
  Lock,
  Mic,
  Package,
  Pill,
  Shield,
  Sparkles,
  Wifi,
} from "lucide-react";
import { AiraLogo } from "@/components/aira-logo";
import { LanguageToggle } from "@/components/language-toggle";

export default function CreamIslandLandingPage() {
  const locale = useLocale();
  const tCommon = useTranslations("common");
  const isHi = locale === "hi";

  const [nowTime, setNowTime] = React.useState("08:30");
  const [nowDate, setNowDate] = React.useState("Monday, December 7");

  React.useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setNowTime(
        now.toLocaleTimeString(isHi ? "hi-IN" : "en-US", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      );
      setNowDate(
        now.toLocaleDateString(isHi ? "hi-IN" : "en-US", {
          weekday: "long",
          day: "numeric",
          month: "long",
        })
      );
    };
    updateClock();
    const id = setInterval(updateClock, 10000);
    return () => clearInterval(id);
  }, [isHi]);

  const featureMarks = isHi
    ? [
        { icon: Mic, line1: "हैंड्स-फ्री", line2: "वॉइस साथी" },
        { icon: Bell, line1: "समय पर", line2: "दवा अलार्म" },
        { icon: Package, line1: "कम स्टॉक", line2: "रीस्टॉक अलर्ट" },
        { icon: AlertTriangle, line1: "हार्डवेयर", line2: "एसओएस बटन" },
        { icon: Eye, line1: "लाइव आंखें", line2: "3.5\" स्क्रीन" },
        { icon: Activity, line1: "रीयल-टाइम", line2: "परिवार सिंक" },
        { icon: Languages, line1: "हिन्दी और", line2: "English दोनों" },
        { icon: Wifi, line1: "ऑफलाइन", line2: "बुजुर्ग मोड" },
      ]
    : [
        { icon: Mic, line1: "Hands-free", line2: "Hey Aira voice" },
        { icon: Bell, line1: "Smart dose", line2: "pill alarms" },
        { icon: Package, line1: "Auto restock", line2: "pharmacy alerts" },
        { icon: AlertTriangle, line1: "One-press", line2: "hardware SOS" },
        { icon: Eye, line1: "Live expressive", line2: "3.5\" LCD eyes" },
        { icon: Activity, line1: "Instant SSE", line2: "family sync" },
        { icon: Languages, line1: "Bilingual", line2: "Hindi & English" },
        { icon: Wifi, line1: "Offline-first", line2: "elder PWA view" },
      ];

  return (
    <div className="min-h-screen bg-[#FFF0DF] text-[#292524] flex flex-col overflow-x-hidden">
      {/* Edge-to-Edge Transparent Sticky Navbar (0px outer corners, 1px hairline) */}
      <header className="sticky top-0 z-40 w-full bg-[#FFF0DF]/95 backdrop-blur-md border-b border-[#292524]/[0.07] animate-header-rise">
        <div className="max-w-6xl mx-auto px-3 sm:px-8 h-16 sm:h-24 flex items-center justify-between gap-2 sm:gap-4">
          {/* Far Left: Brand + Version Tag */}
          <Link href={`/${locale}`} className="flex items-center gap-2 sm:gap-3 group shrink-0">
            <AiraLogo size="sm" className="group-hover:scale-105 cream-transition" />
            <span className="font-bold text-lg sm:text-xl tracking-tight text-[#292524]">AIRA</span>
            <span className="hidden min-[400px]:inline-block px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold bg-[#292524]/[0.06] text-[#57534E] border border-[#292524]/10">
              Care v1.0
            </span>
          </Link>

          {/* Center-Right Links & Right CTA Pill */}
          <div className="flex items-center gap-1.5 sm:gap-6 shrink-0">
            <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-[#57534E]">
              <Link href={`/${locale}/login`} className="hover:text-[#292524] cream-transition">
                {isHi ? "परिवार लॉगिन" : "Caregiver Portal"}
              </Link>
              <Link href={`/${locale}/login?tab=elder`} className="hover:text-[#292524] cream-transition">
                {isHi ? "बुजुर्ग मोड" : "Elder View"}
              </Link>
            </nav>

            <LanguageToggle />

            <Link
              href={`/${locale}/login`}
              className="inline-flex items-center gap-1.5 h-8 sm:h-10 px-3 sm:px-5 rounded-full bg-[#FFF0DF] text-[#292524] text-xs sm:text-sm font-bold border border-[#292524]/12 hover:bg-[#F7E2CA]/70 cream-transition shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#FF6900]" />
              <span>{isHi ? "खोलें" : "Open App"}</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {/* Hero Composition */}
        <section className="max-w-5xl mx-auto px-4 sm:px-8 pt-8 sm:pt-16 pb-8 sm:pb-10 text-center">
          {/* Oversized 2-Line Tight Display Headline with Coral/Lilac Highlight */}
          <h1 className="max-w-4xl mx-auto text-[40px] min-[390px]:text-[46px] sm:text-7xl md:text-[84px] font-bold tracking-[-0.03em] leading-[1.03] text-[#292524]">
            {isHi ? (
              <>
                देखभाल जो <span className="cream-highlight">सुनती है</span>
                <br />
                हर रोज़ साथ रहती है।
              </>
            ) : (
              <>
                Care that <span className="cream-highlight">listens</span>
                <br />
                every single day.
              </>
            )}
          </h1>

          <p className="max-w-xl mx-auto mt-6 text-base sm:text-lg text-[#57534E] leading-relaxed">
            {tCommon("tagline")} — {isHi
              ? "बुजुर्गों के लिए सरल आवाज़ साथी और परिवार के लिए रीयल-टाइम दवा व SOS डैशबोर्ड।"
              : "A calm voice companion on Raspberry Pi paired with real-time medicine & SOS tracking for family."}
          </p>

          {/* Primary Charcoal CTA + Secondary Cream Hairline Tier CTA */}
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href={`/${locale}/login`}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 h-12 px-6 rounded-[12px] bg-[#1C1917] text-[#FFF0DF] font-bold text-[15px] hover:bg-[#292524] cream-transition active:scale-[0.98]"
            >
              <Heart className="w-4 h-4 fill-current text-[#EFABFB]" />
              <span>{isHi ? "केयरगिवर डैशबोर्ड" : "Sign In as Caregiver"}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>

            <Link
              href={`/${locale}/login?tab=elder`}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 h-12 px-5 rounded-[12px] bg-[#FFF0DF] text-[#292524] font-bold text-[15px] border border-[#292524]/12 hover:bg-[#F7E2CA]/60 cream-transition active:scale-[0.98]"
            >
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] bg-[#FFF7ED] border border-[#FF6900]/20 text-[#FF6900]">
                <Shield className="w-3.5 h-3.5" />
              </span>
              <span>{isHi ? "बुजुर्ग आसान व्यू" : "Elder Simple View"}</span>
              <span className="px-2 py-0.5 rounded-full bg-[#1C1917] text-[#FFF0DF] text-[11px] font-bold">
                PIN
              </span>
            </Link>
          </div>

          {/* Signature Saturated Violet Media Surface (Single Color Event in Composition) */}
          <div className="relative mt-12 sm:mt-16 max-w-4xl mx-auto">
            {/* Soft Lilac Radial Glow Behind Mockup Edge */}
            <div
              className="absolute -inset-6 rounded-[28px] pointer-events-none opacity-65 blur-2xl"
              style={{
                background: "radial-gradient(circle, rgba(245, 208, 254, 0.75) 0%, rgba(255, 240, 223, 0) 70%)",
              }}
            />

            <div className="relative cream-island-device p-4 sm:p-8 md:p-10 text-left min-h-[340px] sm:min-h-[450px] flex flex-col justify-between">
              {/* Top Glass Lock / Live Pill */}
              <div className="flex items-center justify-between gap-2 sm:gap-3">
                <div className="glass-island inline-flex items-center gap-1.5 sm:gap-2 px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold text-[#FFF0DF]">
                  <Lock className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#EFABFB]" />
                  <span>{isHi ? "AIRA लाइव नोड" : "AIRA Pi Hardware Live"}</span>
                  <span className="w-2 h-2 rounded-full bg-[#52F5A5] animate-pulse" />
                </div>

                <div className="glass-island hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium text-[#FFF0DF]/90">
                  <span>{isHi ? "स्पीकर: Mivi Play" : "Audio: Mivi Play"}</span>
                </div>
              </div>

              {/* Center Device Telemetry: Date, Oversized Digital Clock, Expressive Eyes & Status */}
              <div className="my-6 sm:my-10 flex flex-col items-center text-center">
                <p className="text-[11px] sm:text-sm uppercase tracking-[0.16em] text-[#FFF0DF]/75 font-semibold">
                  {nowDate}
                </p>

                <div className="clock-face text-5xl sm:text-7xl md:text-[88px] font-bold text-[#FFF0DF] leading-none mt-2">
                  {nowTime}
                </div>

                {/* Live Eyes Preview Strip */}
                <div className="mt-6 flex items-center justify-center gap-7 sm:gap-9 py-3 px-6 rounded-2xl bg-[#060A12]/45 border border-[#FFF0DF]/10">
                  <span className="w-7 h-10 sm:w-9 sm:h-12 rounded-[10px] bg-[#2ED5FF] shadow-[0_0_20px_rgba(46,213,255,0.65)] inline-block" />
                  <span className="w-7 h-10 sm:w-9 sm:h-12 rounded-[10px] bg-[#2ED5FF] shadow-[0_0_20px_rgba(46,213,255,0.65)] inline-block" />
                </div>

                <p className="mt-4 text-sm text-[#FFF0DF]/85 font-medium">
                  {isHi
                    ? "\"नमस्ते दादाजी — आज 4 में से 3 दवाइयां हो चुकी हैं, 1 बाकी है।\""
                    : "\"Good morning Dadaji — 3 out of 4 medicines completed today, 1 left.\""}
                </p>
              </div>

              {/* Base Frosted-Glass Care Card */}
              <div className="glass-island rounded-[14px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-[10px] bg-[#FFF0DF]/15 border border-[#FFF0DF]/20 flex items-center justify-center shrink-0">
                    <Pill className="w-5 h-5 text-[#EFABFB]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-bold text-[#FFF0DF] truncate">
                      {isHi ? "सुबह की खुराक • 08:00 AM" : "Morning Dose Schedule • 08:00 AM"}
                    </p>
                    <p className="text-xs text-[#FFF0DF]/75 truncate">
                      {isHi ? "सिंक्ड: परिवार डैशबोर्ड + रास्पबेरी पाई" : "Synced live across Caregiver Webapp & Raspberry Pi"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                  <div className="flex-1 sm:w-28 h-1.5 rounded-full bg-[#FFF0DF]/20 overflow-hidden">
                    <div className="h-full w-3/4 rounded-full bg-[#EFABFB]" />
                  </div>
                  <span className="text-xs font-bold text-[#FFF0DF] clock-face">75%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Micro-Annotation Beneath Media Card */}
          <p className="mt-6 text-xs italic text-[#78716C] flex items-center justify-center gap-1.5">
            <span>↗</span>
            <span>
              {isHi
                ? "लाइव Raspberry Pi हार्डवेयर साथी और रियल-टाइम SSE डैशबोर्ड से जुड़ा हुआ"
                : "Simulated live view — synced directly with Raspberry Pi hardware & Caregiver SSE stream"}
            </span>
          </p>
        </section>

        {/* Strict 4x2 Uniform Feature Grid on Flat Cream (Zero Card Chrome) */}
        <section className="max-w-5xl mx-auto px-4 sm:px-8 py-14 sm:py-20">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-12 sm:gap-y-14">
            {featureMarks.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.line1 + item.line2} className="flex flex-col items-center text-center gap-3">
                  <Icon className="w-7 h-7 text-[#292524] stroke-[1.75]" />
                  <div className="text-base sm:text-lg font-bold tracking-[-0.02em] leading-snug text-[#292524]">
                    <div>{item.line1}</div>
                    <div>{item.line2}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Second Conversion Point */}
          <div className="mt-16 flex flex-col items-center gap-4 text-center">
            <Link
              href={`/${locale}/register`}
              className="inline-flex items-center justify-center gap-2.5 h-12 px-7 rounded-[12px] bg-[#1C1917] text-[#FFF0DF] font-bold text-[15px] hover:bg-[#292524] cream-transition active:scale-[0.98]"
            >
              <span>{isHi ? "नया परिवार खाता बनाएं" : "Create Caregiver Account"}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <p className="text-xs text-[#78716C] max-w-md">{tCommon("disclaimer")}</p>
          </div>
        </section>
      </main>

      {/* Closing Signature Footer with Low-Contrast Giant Wordmark */}
      <footer className="pt-8 pb-2 overflow-hidden text-center">
        <div className="flex items-center justify-center gap-6 text-xs font-semibold text-[#57534E] mb-6">
          <Link href={`/${locale}/login`} className="hover:text-[#292524] cream-transition">
            {isHi ? "साइन इन" : "Sign In"}
          </Link>
          <Link href={`/${locale}/login?tab=elder`} className="hover:text-[#292524] cream-transition">
            {isHi ? "बुजुर्ग लॉगिन" : "Elder PIN Login"}
          </Link>
          <Link href={`/${locale}/register`} className="hover:text-[#292524] cream-transition">
            {isHi ? "रजिस्टर" : "Register"}
          </Link>
        </div>
        <div
          aria-hidden="true"
          className="text-[22vw] leading-[0.8] font-bold tracking-[-0.05em] text-[#292524]/[0.045] select-none pointer-events-none"
        >
          AIRA
        </div>
      </footer>
    </div>
  );
}
