"use client";

import * as React from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  Eye,
  Heart,
  Languages,
  Mic,
  Package,
  Pill,
  Shield,
  Wifi,
} from "lucide-react";
import { AiraLogo } from "@/components/aira-logo";
import { LanguageToggle } from "@/components/language-toggle";

export default function MedicalOverviewLandingPage() {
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

  const capabilityFeed = isHi
    ? [
        { icon: Mic, title: "हैंड्स-फ्री वॉइस साथी", subtitle: "\"Hey Aira\" से तुरंत बात करें", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
        { icon: Bell, title: "स्मार्ट दवा अलार्म", subtitle: "समय पर Mivi Play स्पीकर रिमाइंडर", accent: "bg-[#C62828]/10 text-[#C62828]" },
        { icon: Package, title: "ऑटो रीस्टॉक अलर्ट", subtitle: "वसुंधरा मेडिकोस को तुरंत ऑर्डर", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
        { icon: AlertTriangle, title: "2-वायर हार्डवेयर SOS", subtitle: "तुरंत परिवार व डॉक्टर अलर्ट", accent: "bg-[#C62828]/10 text-[#C62828]" },
        { icon: Eye, title: "लाइव 3.5\" डिस्प्ले आंखें", subtitle: "जीरो-लैग एक्सप्रेसिव Pi डिस्प्ले", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
        { icon: Activity, title: "रीयल-टाइम SSE सिंक", subtitle: "परिवार व बुजुर्ग व्यू तुरंत अपडेट", accent: "bg-[#C62828]/10 text-[#C62828]" },
        { icon: Languages, title: "द्विभाषी (हिन्दी / English)", subtitle: "सरल भाषा और बड़ा फॉन्ट विकल्प", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
        { icon: Wifi, title: "ऑफलाइन बुजुर्ग PWA", subtitle: "नेटवर्क न होने पर भी सुरक्षित सिंक", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
      ]
    : [
        { icon: Mic, title: "Hands-Free Voice Companion", subtitle: "Instant Hindi & English support with Hey Aira", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
        { icon: Bell, title: "Smart Dose Reminders", subtitle: "Automated voice alarms & Mivi Play speaker chime", accent: "bg-[#C62828]/10 text-[#C62828]" },
        { icon: Package, title: "Auto Restock Alerts", subtitle: "Track pill days left & message Vasundhra Medicos", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
        { icon: AlertTriangle, title: "One-Press Hardware SOS", subtitle: "Dedicated GPIO push switch + escalating alerts", accent: "bg-[#C62828]/10 text-[#C62828]" },
        { icon: Eye, title: "Live 3.5\" Companion Eyes", subtitle: "Smooth reactive expressions on Pi framebuffer", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
        { icon: Activity, title: "Real-Time Family SSE Sync", subtitle: "Automatic live dashboard & status updates", accent: "bg-[#C62828]/10 text-[#C62828]" },
        { icon: Languages, title: "Bilingual Interface", subtitle: "Full English & Hindi support with A/A+/A++ sizing", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
        { icon: Wifi, title: "Offline Elder Simple View", subtitle: "Resilient IndexedDB & local queue sync", accent: "bg-[#EADBCF]/25 text-[#2B2623]" },
      ];

  return (
    <div className="min-h-screen bg-[#FFF8F1] text-[#2B2623] flex flex-col overflow-x-hidden">
      {/* Top Clean Header */}
      <header className="sticky top-0 z-40 w-full bg-[#FFF8F1]/95 backdrop-blur-md border-b border-[#EADBCF]/30 pt-[env(safe-area-inset-top,0px)] animate-header-rise">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
          <Link href={`/${locale}`} className="flex items-center gap-2.5 group shrink-0">
            <AiraLogo size="sm" className="group-hover:scale-105 medical-transition" />
            <div>
              <span className="font-black text-xl tracking-tight text-[#2B2623]">AIRA</span>
              <span className="hidden min-[400px]:inline-block ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white border border-[#EADBCF]/40 text-[#6B5F58]">
                Care
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <LanguageToggle />
            <Link
              href={`/${locale}/login`}
              className="inline-flex items-center gap-1.5 h-9 sm:h-10 px-4 rounded-full bg-[#B5472F] text-white text-xs sm:text-sm font-extrabold shadow-[0_8px_20px_-4px_rgba(181,71,47,0.3)] hover:bg-[#983823] medical-transition shrink-0"
            >
              <span>{isHi ? "साइन इन" : "Sign In"}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-16 space-y-10">
        {/* Hero Headline & Primary / Secondary CTAs */}
        <section className="text-center space-y-5">
          <p className="text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.18em] text-[#6B5F58]">
            {isHi ? "बुजुर्ग देखभाल और दवा साथी" : "SOOTHING ELDER CARE & MEDICINE COMPANION"}
          </p>

          <h1 className="text-[38px] min-[400px]:text-[44px] sm:text-6xl font-black tracking-tight leading-[1.05] text-[#2B2623]">
            {isHi ? (
              <>
                देखभाल जो <span className="cream-highlight">सुनती है</span>
                <br />
                हर रोज़ साथ रहती है।
              </>
            ) : (
              <>
                Care that <span className="cream-highlight">listens</span>,
                <br />
                calmly every day.
              </>
            )}
          </h1>

          <p className="max-w-lg mx-auto text-sm sm:text-base font-semibold text-[#6B5F58] leading-relaxed">
            {tCommon("tagline")} — {isHi
              ? "परिवार के लिए शांत मेडिकल डैशबोर्ड और बुजुर्गों के लिए सरल वॉइस व 1-टैप व्यू।"
              : "Soothing clinical clarity for family caregivers paired with a calming voice & 1-tap elder companion."}
          </p>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href={`/${locale}/login`}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 h-12 px-7 rounded-[16px] bg-[#B5472F] text-white font-extrabold text-[15px] shadow-[0_12px_28px_-6px_rgba(181,71,47,0.32)] hover:bg-[#983823] medical-transition active:scale-[0.98]"
            >
              <Heart className="w-4 h-4 fill-current" />
              <span>{isHi ? "केयरगिवर डैशबोर्ड" : "Caregiver Dashboard"}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>

            <Link
              href={`/${locale}/login?tab=elder`}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 h-12 px-6 rounded-[16px] bg-white text-[#2B2623] font-extrabold text-[15px] border border-[#EADBCF]/50 hover:bg-[#EADBCF]/15 medical-transition active:scale-[0.98]"
            >
              <Shield className="w-4 h-4 text-[#2B2623]" />
              <span>{isHi ? "बुजुर्ग आसान व्यू" : "Elder Simple View"}</span>
              <span className="px-2 py-0.5 rounded-full bg-[#2B2623] text-white text-[10px] font-bold">
                PIN
              </span>
            </Link>
          </div>
        </section>

        {/* Oversized 40px Hero Feature Card */}
        <section className="medical-hero-card p-6 sm:p-9">
          {/* Top-right Decorative Sage Blob (#EADBCF/20) */}
          <div
            aria-hidden="true"
            className="absolute -top-12 -right-12 w-52 h-52 rounded-full bg-[#EADBCF]/25 pointer-events-none"
          />

          <div className="relative z-10 space-y-6">
            {/* Top Row: 64x64 Icon Holder + Live Digital Clock */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-[20px] bg-[#FFF8F1] border border-[#EADBCF]/40 flex items-center justify-center text-3xl shrink-0">
                  🩺
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#6B5F58] block">
                    {nowDate}
                  </span>
                  <h2 className="text-xl font-black text-[#2B2623] tracking-tight">
                    {isHi ? "लाइव हार्डवेयर और दवा स्थिति" : "Live Companion Telemetry"}
                  </h2>
                </div>
              </div>

              <div className="self-start sm:self-auto px-4 py-2 rounded-full bg-[#2B2623] text-white inline-flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#C62828] animate-pulse" />
                <span className="clock-face text-lg font-black">{nowTime}</span>
              </div>
            </div>

            {/* Nested 2-Column Bento Metric Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="bento-metric-card p-3.5 flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-[#C62828]/10 text-[#C62828] flex items-center justify-center shrink-0">
                  <Pill className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B5F58] block">
                    {isHi ? "आज की दवाइयां" : "TODAY'S SCHEDULE"}
                  </span>
                  <p className="text-sm font-bold text-[#2B2623] truncate">
                    {isHi ? "4 में से 3 पूर्ण • 1 बाकी" : "3 of 4 Taken • 1 Remaining"}
                  </p>
                </div>
              </div>

              <div className="bento-metric-card p-3.5 flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-[#C62828]/10 text-[#C62828] flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B5F58] block">
                    {isHi ? "हार्डवेयर स्थिति" : "RASPBERRY PI NODE"}
                  </span>
                  <p className="text-sm font-bold text-[#2B2623] truncate">
                    {isHi ? "Mivi Play + लाइव 3.5\" आंखें" : "Mivi Play + 3.5\" Live Eyes"}
                  </p>
                </div>
              </div>
            </div>

            {/* Bottom Info Box (#EADBCF/20) */}
            <div className="p-4 rounded-[20px] bg-[#EADBCF]/20 border border-[#EADBCF]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-[#2B2623]">
              <span>
                {isHi
                  ? "\"आज 4 में से 3 दवाइयां पूरी हो गई हैं, और 1 बाकी हैं।\""
                  : "\"Today: 3 out of 4 medicines completed, 1 left.\""}
              </span>
              <Link
                href={`/${locale}/login`}
                className="inline-flex items-center gap-1 text-[#C62828] font-extrabold hover:underline shrink-0"
              >
                <span>{isHi ? "डैशबोर्ड खोलें" : "View Live"}</span>
                <span>&rarr;</span>
              </Link>
            </div>
          </div>
        </section>

        {/* Secondary Feed Items (24px Rounded White Cards with 56px Icon + Trailing 40px Circle) */}
        <section className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xl font-black text-[#2B2623] tracking-tight">
              {isHi ? "मुख्य देखभाल सुविधाएं" : "Built for Calm Daily Care"}
            </h2>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B5F58]">
              {isHi ? "लाइव सिंक्ड" : "ALWAYS SYNCED"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {capabilityFeed.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-[24px] bg-white border border-[#EADBCF]/35 p-4 flex items-center justify-between gap-3.5 shadow-[0_20px_50px_-12px_rgba(90,50,30,0.06)] medical-transition hover:border-[#EADBCF]"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className={`w-14 h-14 rounded-[18px] ${item.accent} flex items-center justify-center shrink-0`}>
                      <Icon className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[16px] sm:text-[18px] font-extrabold text-[#2B2623] leading-snug truncate">
                        {item.title}
                      </h3>
                      <p className="text-xs font-semibold text-[#6B5F58] truncate">{item.subtitle}</p>
                    </div>
                  </div>
                  <div className="w-10 h-10 rounded-full border border-[#EADBCF]/45 flex items-center justify-center text-[#6B5F58] shrink-0">
                    <Check className="w-4 h-4" />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Closing Action */}
        <section className="text-center pt-4 space-y-3">
          <Link
            href={`/${locale}/register`}
            className="inline-flex items-center justify-center gap-2 h-12 px-7 rounded-[16px] bg-[#2B2623] text-white font-extrabold text-[15px] hover:bg-[#983823] medical-transition"
          >
            <span>{isHi ? "नया परिवार खाता बनाएं" : "Create Family Account"}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
          <p className="text-xs text-[#6B5F58] max-w-md mx-auto">{tCommon("disclaimer")}</p>
        </section>
      </main>
    </div>
  );
}
