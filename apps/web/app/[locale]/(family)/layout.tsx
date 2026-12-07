"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Activity, AlertTriangle, LogOut, Pill, Settings, Users } from "lucide-react";

import { ElderProvider } from "@/components/elder-context";
import { ElderSwitcher } from "@/components/elder-switcher";
import { DeviceLiveBadge } from "@/components/device-live-badge";
import { LanguageToggle } from "@/components/language-toggle";
import { NotificationInbox } from "@/components/notification-inbox";
import { RestockAlertBanner } from "@/components/restock-alert-banner";
import { SosLiveBanner } from "@/components/sos-live-banner";
import { MedicineAlarmBanner } from "@/components/medicine-alarm-banner";
import { AiraLogo } from "@/components/aira-logo";

export default function FamilyLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const pathname = usePathname();

  const navItems = [
    { href: `/${locale}/status`, label: t("status"), icon: Activity },
    { href: `/${locale}/medicines`, label: t("medicines"), icon: Pill },
    { href: `/${locale}/sos`, label: t("sos"), icon: AlertTriangle },
    { href: `/${locale}/team`, label: t("team"), icon: Users },
    { href: `/${locale}/settings/notifications`, label: t("settings"), icon: Settings },
  ];

  const handleSignOut = async () => {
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
  };

  return (
    <ElderProvider>
      <div className="min-h-screen min-h-[100dvh] bg-[#FFF0DF] text-[#292524] flex flex-col font-sans overflow-x-hidden">
        {/* Edge-to-Edge Square-Cornered Sticky Navbar */}
        <header className="sticky top-0 z-40 w-full bg-[#FFF0DF]/95 backdrop-blur-md border-b border-[#292524]/10 rounded-none pt-[env(safe-area-inset-top,0px)] animate-header-rise">
          <div className="max-w-6xl mx-auto px-2.5 sm:px-6 h-14 sm:h-[72px] flex items-center justify-between gap-1.5 sm:gap-4">
            {/* Left: Wordmark + Care Tag + Elder Switcher */}
            <div className="flex items-center gap-1.5 sm:gap-5 min-w-0">
              <Link href={`/${locale}/status`} className="flex items-center gap-2 group shrink-0">
                <AiraLogo size="sm" className="group-hover:scale-105 cream-transition" />
                <span className="font-bold text-lg text-[#292524] hidden sm:inline tracking-[-0.02em]">
                  AIRA
                </span>
                <span className="hidden md:inline-block px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#292524]/[0.06] text-[#57534E] border border-[#292524]/10">
                  Care
                </span>
              </Link>

              <ElderSwitcher />
            </div>

            {/* Right: Live Pi Badge, Inbox, Language Pill, Sign Out */}
            <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
              <DeviceLiveBadge />
              <NotificationInbox />
              <LanguageToggle />
              <button
                type="button"
                onClick={handleSignOut}
                aria-label={t("signOut")}
                title={t("signOut")}
                className="inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full border border-[#292524]/12 bg-[#FFF0DF] text-[#57534E] hover:text-[#292524] hover:bg-[#F7E2CA]/60 cream-transition active:scale-95 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            </div>
          </div>

          {/* Desktop & Tablet Sub-Navigation */}
          <nav className="max-w-6xl mx-auto px-4 sm:px-6 hidden sm:flex border-t border-[#292524]/[0.07] gap-6">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-2 py-3 text-sm font-semibold border-b-2 cream-transition ${
                    isActive
                      ? "border-[#1C1917] text-[#292524] font-bold"
                      : "border-transparent text-[#57534E] hover:text-[#292524] hover:border-[#292524]/25"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </header>

        {/* Live SOS Alert Banner */}
        <SosLiveBanner />

        {/* Medicine Alarm Banner */}
        <MedicineAlarmBanner />

        {/* Low Stock / Restock Medicine Alert Banner */}
        <RestockAlertBanner />

        {/* Main Content */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-3.5 py-5 sm:p-6 md:p-8 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] sm:pb-10">
          {children}
        </main>

        {/* Mobile Bottom Navigation */}
        <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FFF0DF]/95 backdrop-blur-md border-t border-[#292524]/12 h-[calc(4.25rem+env(safe-area-inset-bottom,0px))] pb-[env(safe-area-inset-bottom,0px)]">
          <div className="flex justify-around items-center h-[4.25rem] px-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex flex-col items-center justify-center flex-1 h-full py-1 text-[10px] font-semibold cream-transition active:scale-95 ${
                    isActive ? "text-[#292524] font-bold" : "text-[#57534E]"
                  }`}
                >
                  <div
                    className={`px-3 py-1 rounded-full cream-transition ${
                      isActive ? "bg-[#1C1917] text-[#FFF0DF]" : "bg-transparent"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="mt-0.5 leading-tight tracking-tight truncate w-full text-center px-0.5">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </ElderProvider>
  );
}
