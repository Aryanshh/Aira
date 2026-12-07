"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Activity, AlertTriangle, LogOut, Pill, Settings, ShieldAlert, Users } from "lucide-react";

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

  // Mobile floating bar puts Status + Medicines left, SOS Center FAB middle, Team + Settings right
  const mobileLeftItems = [navItems[0], navItems[1]];
  const mobileCenterSos = navItems[2];
  const mobileRightItems = [navItems[3], navItems[4]];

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
      <div className="min-h-screen min-h-[100dvh] bg-[#FFF8F1] text-[#2B2623] flex flex-col font-sans overflow-x-hidden">
        {/* Clean Top Header on #FFF8F1 */}
        <header className="sticky top-0 z-40 w-full bg-[#FFF8F1]/95 backdrop-blur-md border-b border-[#EADBCF]/30 pt-[max(0.5rem,env(safe-area-inset-top,0px))] animate-header-rise">
          <div className="max-w-5xl mx-auto px-3 sm:px-6 h-14 sm:h-[72px] flex items-center justify-between gap-1.5 sm:gap-4">
            {/* Left: Brand + Elder Switcher */}
            <div className="flex items-center gap-1.5 sm:gap-4 min-w-0">
              <Link href={`/${locale}/status`} className="flex items-center gap-2 group shrink-0">
                <AiraLogo size="sm" className="group-hover:scale-105 medical-transition" />
                <span className="font-black text-lg text-[#2B2623] hidden sm:inline tracking-tight">
                  AIRA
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
                className="inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full border border-[#EADBCF]/45 bg-white text-[#6B5F58] hover:text-[#2B2623] hover:border-[#EADBCF] medical-transition active:scale-95 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            </div>
          </div>

          {/* Desktop & Tablet Sub-Navigation */}
          <nav className="max-w-5xl mx-auto px-4 sm:px-6 hidden sm:flex border-t border-[#EADBCF]/20 gap-6">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-2 py-3 text-sm font-bold border-b-2 medical-transition ${
                    isActive
                      ? "border-[#C62828] text-[#2B2623]"
                      : "border-transparent text-[#6B5F58] hover:text-[#2B2623] hover:border-[#EADBCF]"
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? "text-[#C62828]" : ""}`} />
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

        {/* Main Content Area (Generous clearance below for Floating Pill Nav) */}
        <main className="flex-1 max-w-5xl w-full mx-auto px-3.5 py-5 sm:p-6 md:p-8 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] sm:pb-10">
          {children}
        </main>

        {/* Mobile Floating Pill Bottom Navigation (#2B2623) with Elevated Center Red FAB (#C62828) */}
        <div className="sm:hidden fixed bottom-2 inset-x-3 z-40 pb-[env(safe-area-inset-bottom,0px)] pointer-events-none">
          <nav
            aria-label="Mobile navigation"
            className="pointer-events-auto relative mx-auto max-w-md h-16 rounded-full bg-[#2B2623] shadow-[0_20px_50px_-12px_rgba(90,50,30,0.35)] px-2 grid grid-cols-5 items-center"
          >
            {mobileLeftItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex flex-col items-center justify-center h-12 min-w-[48px] rounded-full medical-transition active:scale-95 ${
                    isActive ? "text-white" : "text-[#EADBCF]"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] font-bold tracking-tight mt-0.5 truncate max-w-[58px]">
                    {item.label}
                  </span>
                </Link>
              );
            })}

            {/* Center Floating Action Button (56px Red Circle, -32px Vertical Cutout Offset, 4px #FFF8F1 Border) */}
            <div className="flex items-center justify-center">
              <Link
                href={mobileCenterSos.href}
                aria-label={mobileCenterSos.label}
                title={mobileCenterSos.label}
                className="-mt-8 w-14 h-14 rounded-full bg-[#C62828] border-4 border-[#FFF8F1] text-white flex items-center justify-center shadow-[0_12px_28px_-4px_rgba(198,40,40,0.45)] hover:bg-[#B71C1C] medical-transition active:scale-95"
              >
                <ShieldAlert className="w-6 h-6" />
              </Link>
            </div>

            {mobileRightItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex flex-col items-center justify-center h-12 min-w-[48px] rounded-full medical-transition active:scale-95 ${
                    isActive ? "text-white" : "text-[#EADBCF]"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] font-bold tracking-tight mt-0.5 truncate max-w-[58px]">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
    </ElderProvider>
  );
}
