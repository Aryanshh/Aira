"use client";

import * as React from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Heart, QrCode, Shield, Sparkles, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LanguageToggle } from "@/components/language-toggle";
import { AiraLogo } from "@/components/aira-logo";

export default function LoginPage() {
  const t = useTranslations("auth");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = React.useState<"team" | "elder">("team");

  React.useEffect(() => {
    if (searchParams?.get("tab") === "elder") {
      setActiveTab("elder");
    }
  }, [searchParams]);

  // Family / Caregiver state
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [teamLoading, setTeamLoading] = React.useState(false);
  const [teamError, setTeamError] = React.useState("");

  // Elder state
  const [accessCode, setAccessCode] = React.useState("");
  const [pin, setPin] = React.useState("");
  const [elderLoading, setElderLoading] = React.useState(false);
  const [elderError, setElderError] = React.useState("");

  const handleTeamLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeamLoading(true);
    setTeamError("");

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        if (errorData.code === "EMAIL_NOT_VERIFIED") {
          setTeamError(t("emailNotVerified"));
        } else {
          setTeamError(errorData.detail || t("loginFailed"));
        }
        setTeamLoading(false);
        return;
      }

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

      window.location.href = `/${locale}/status`;
    } catch {
      setTeamError(t("loginFailed"));
      setTeamLoading(false);
    }
  };

  const handleElderLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setElderLoading(true);
    setElderError("");

    try {
      const res = await fetch("/api/v1/auth/elder/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ access_code: accessCode.trim().toUpperCase(), pin: pin.trim() }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        if (errorData.code === "ELDER_LOCKED") {
          setElderError(t("elderLocked"));
        } else {
          setElderError(errorData.detail || t("loginFailed"));
        }
        setElderLoading(false);
        return;
      }

      window.location.href = `/${locale}/elder`;
    } catch {
      setElderError(t("loginFailed"));
      setElderLoading(false);
    }
  };

  const fillDemoCaregiver = () => {
    setEmail("caregiver@aira.example.com");
    setPassword("Password123!");
    setTeamError("");
  };

  const fillDemoElder = () => {
    setAccessCode("AIRA-7K3Q");
    setPin("1234");
    setElderError("");
  };

  return (
    <div className="min-h-screen bg-[#FFF0DF] text-[#292524] flex flex-col">
      {/* Edge-to-Edge Transparent Top Bar */}
      <header className="w-full border-b border-[#292524]/[0.08] bg-[#FFF0DF]/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 h-16 sm:h-20 flex justify-between items-center gap-3">
          <Link href={`/${locale}`} className="flex items-center gap-2.5 group">
            <AiraLogo size="sm" className="group-hover:scale-105 cream-transition" />
            <span className="font-bold text-lg tracking-tight text-[#292524]">AIRA</span>
            <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#292524]/[0.06] text-[#57534E]">
              Care
            </span>
          </Link>

          <div className="flex items-center gap-2.5">
            <Link
              href={`/${locale}`}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[#57534E] hover:text-[#292524] px-3 py-1.5 rounded-full cream-transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{locale === "hi" ? "होम" : "Overview"}</span>
            </Link>
            <LanguageToggle />
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md space-y-6">
          {/* Editorial Display Intro */}
          <div className="text-center space-y-2">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-[-0.025em] leading-[1.1] text-[#292524]">
              {t("loginTitle")}
            </h1>
            <p className="text-sm text-[#57534E]">{tCommon("tagline")}</p>
          </div>

          {/* Main Flat Cream Card */}
          <Card className="bg-[#FFF0DF] border-[#292524]/12 p-6 sm:p-7">
            {/* Segmented Control */}
            <div
              className="grid grid-cols-2 p-1 bg-[#F7E2CA]/80 rounded-[12px] mb-6 border border-[#292524]/[0.07]"
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "team"}
                onClick={() => setActiveTab("team")}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-[9px] text-sm font-bold cream-transition ${
                  activeTab === "team"
                    ? "bg-[#1C1917] text-[#FFF0DF]"
                    : "text-[#57534E] hover:text-[#292524]"
                }`}
              >
                <Users className="w-4 h-4" />
                <span>{t("familyCaregiverTab")}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "elder"}
                onClick={() => setActiveTab("elder")}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-[9px] text-sm font-bold cream-transition ${
                  activeTab === "elder"
                    ? "bg-[#1C1917] text-[#FFF0DF]"
                    : "text-[#57534E] hover:text-[#292524]"
                }`}
              >
                <Shield className="w-4 h-4" />
                <span>{t("elderTab")}</span>
              </button>
            </div>

            {activeTab === "team" ? (
              <form onSubmit={handleTeamLogin} className="space-y-4">
                {teamError && (
                  <div className="p-3.5 bg-warning-bg text-warning rounded-[12px] text-sm font-semibold border border-[#B45309]/25">
                    {teamError}
                  </div>
                )}

                <Input
                  label={t("emailLabel")}
                  type="email"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />

                <Input
                  label={t("passwordLabel")}
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••"
                />

                <div className="flex flex-wrap justify-between items-center gap-2 text-xs pt-1">
                  <button
                    type="button"
                    onClick={fillDemoCaregiver}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF7ED] text-[#292524] border border-[#292524]/10 hover:bg-[#F7E2CA] font-semibold cream-transition"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#FF6900]" />
                    <span>{locale === "hi" ? "डेमो खाता भरें" : "Demo Caregiver"}</span>
                  </button>
                  <Link
                    href={`/${locale}/forgot-password`}
                    className="font-semibold text-[#57534E] hover:text-[#292524] hover:underline"
                  >
                    {t("forgotPassword")}
                  </Link>
                </div>

                <Button type="submit" className="w-full" disabled={teamLoading}>
                  {teamLoading ? tCommon("loading") : t("signInButton")}
                </Button>

                <div className="pt-3 text-center text-sm text-[#57534E]">
                  {t("noAccount")}{" "}
                  <Link href={`/${locale}/register`} className="font-bold text-[#292524] underline decoration-[#EFABFB] decoration-2 underline-offset-4">
                    {t("registerButton")}
                  </Link>
                </div>
              </form>
            ) : (
              <form onSubmit={handleElderLogin} className="space-y-4">
                {elderError && (
                  <div className="p-3.5 bg-warning-bg text-warning rounded-[12px] text-sm font-semibold border border-[#B45309]/25">
                    {elderError}
                  </div>
                )}

                <Input
                  label={t("accessCodeLabel")}
                  type="text"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value)}
                  placeholder={t("accessCodePlaceholder")}
                  className="uppercase tracking-wider text-center text-lg font-bold"
                />

                <Input
                  label={t("pinLabel")}
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="••••"
                  className="text-center text-2xl tracking-[0.5em] font-bold clock-face"
                />

                <div className="flex justify-center text-xs pt-1">
                  <button
                    type="button"
                    onClick={fillDemoElder}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFF7ED] text-[#292524] border border-[#292524]/10 hover:bg-[#F7E2CA] font-semibold cream-transition"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#FF6900]" />
                    <span>{locale === "hi" ? "डेमो बुजुर्ग (AIRA-7K3Q / 1234)" : "Demo Elder (AIRA-7K3Q / 1234)"}</span>
                  </button>
                </div>

                <Button type="submit" size="elder" className="w-full" disabled={elderLoading}>
                  {elderLoading ? tCommon("loading") : t("signInButton")}
                </Button>

                <div className="pt-4 border-t border-[#292524]/10 text-center">
                  <div className="inline-flex items-center justify-center gap-2 text-[#57534E] text-sm font-medium">
                    <QrCode className="w-4 h-4 text-[#FF6900]" />
                    <span>{t("scanQrPrompt")}</span>
                  </div>
                </div>
              </form>
            )}
          </Card>

          <footer className="text-center text-xs text-[#78716C] leading-relaxed">
            <p>{tCommon("disclaimer")}</p>
          </footer>
        </div>
      </div>
    </div>
  );
}
