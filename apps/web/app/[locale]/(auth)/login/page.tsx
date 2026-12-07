"use client";

import * as React from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, QrCode, Shield, Sparkles, Users } from "lucide-react";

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

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [teamLoading, setTeamLoading] = React.useState(false);
  const [teamError, setTeamError] = React.useState("");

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
    <div className="min-h-screen bg-[#FFF8F1] text-[#2B2623] flex flex-col">
      <header className="w-full border-b border-[#EADBCF]/30 bg-[#FFF8F1]/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex justify-between items-center gap-3">
          <Link href={`/${locale}`} className="flex items-center gap-2.5 group">
            <AiraLogo size="sm" className="group-hover:scale-105 medical-transition" />
            <span className="font-black text-xl tracking-tight text-[#2B2623]">AIRA</span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href={`/${locale}`}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold text-[#6B5F58] hover:text-[#2B2623] px-3 py-1.5 rounded-full medical-transition"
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
          <div className="text-center space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#6B5F58]">
              AIRA CARE ACCESS
            </span>
            <h1 className="text-[30px] sm:text-[32px] font-black tracking-tight leading-tight text-[#2B2623]">
              {t("loginTitle")}
            </h1>
            <p className="text-sm font-medium text-[#6B5F58]">{tCommon("tagline")}</p>
          </div>

          <Card className="rounded-[36px] bg-white border border-[#EADBCF]/35 p-6 sm:p-8 shadow-[0_20px_50px_-12px_rgba(90,50,30,0.08)]">
            {/* Segmented Charcoal Control */}
            <div
              className="grid grid-cols-2 p-1.5 bg-[#FFF8F1] rounded-[18px] mb-6 border border-[#EADBCF]/30"
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "team"}
                onClick={() => setActiveTab("team")}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-[13px] text-sm font-extrabold medical-transition ${
                  activeTab === "team"
                    ? "bg-[#2B2623] text-white shadow-xs"
                    : "text-[#6B5F58] hover:text-[#2B2623]"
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
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-[13px] text-sm font-extrabold medical-transition ${
                  activeTab === "elder"
                    ? "bg-[#2B2623] text-white shadow-xs"
                    : "text-[#6B5F58] hover:text-[#2B2623]"
                }`}
              >
                <Shield className="w-4 h-4" />
                <span>{t("elderTab")}</span>
              </button>
            </div>

            {activeTab === "team" ? (
              <form onSubmit={handleTeamLogin} className="space-y-4">
                {teamError && (
                  <div className="p-3.5 bg-[#C62828]/10 text-[#C62828] rounded-[14px] text-sm font-bold border border-[#C62828]/20">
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFF8F1] text-[#2B2623] border border-[#EADBCF]/40 hover:bg-[#EADBCF]/25 font-bold medical-transition"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#C62828]" />
                    <span>{locale === "hi" ? "डेमो खाता भरें" : "Demo Caregiver"}</span>
                  </button>
                  <Link
                    href={`/${locale}/forgot-password`}
                    className="font-bold text-[#6B5F58] hover:text-[#2B2623] hover:underline"
                  >
                    {t("forgotPassword")}
                  </Link>
                </div>

                <Button type="submit" className="w-full" disabled={teamLoading}>
                  {teamLoading ? tCommon("loading") : t("signInButton")}
                </Button>

                <div className="pt-3 text-center text-sm text-[#6B5F58]">
                  {t("noAccount")}{" "}
                  <Link href={`/${locale}/register`} className="font-extrabold text-[#C62828] hover:underline">
                    {t("registerButton")}
                  </Link>
                </div>
              </form>
            ) : (
              <form onSubmit={handleElderLogin} className="space-y-4">
                {elderError && (
                  <div className="p-3.5 bg-[#C62828]/10 text-[#C62828] rounded-[14px] text-sm font-bold border border-[#C62828]/20">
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
                  className="uppercase tracking-wider text-center text-lg font-extrabold"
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
                  className="text-center text-2xl tracking-[0.5em] font-extrabold clock-face"
                />

                <div className="flex justify-center text-xs pt-1">
                  <button
                    type="button"
                    onClick={fillDemoElder}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFF8F1] text-[#2B2623] border border-[#EADBCF]/40 hover:bg-[#EADBCF]/25 font-bold medical-transition"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#C62828]" />
                    <span>{locale === "hi" ? "डेमो बुजुर्ग (AIRA-7K3Q / 1234)" : "Demo Elder (AIRA-7K3Q / 1234)"}</span>
                  </button>
                </div>

                <Button type="submit" size="elder" className="w-full" disabled={elderLoading}>
                  {elderLoading ? tCommon("loading") : t("signInButton")}
                </Button>

                <div className="pt-4 border-t border-[#EADBCF]/30 text-center">
                  <div className="inline-flex items-center justify-center gap-2 text-[#6B5F58] text-sm font-semibold">
                    <QrCode className="w-4 h-4 text-[#C62828]" />
                    <span>{t("scanQrPrompt")}</span>
                  </div>
                </div>
              </form>
            )}
          </Card>

          <footer className="text-center text-xs text-[#8C7E77] leading-relaxed">
            <p>{tCommon("disclaimer")}</p>
          </footer>
        </div>
      </div>
    </div>
  );
}
