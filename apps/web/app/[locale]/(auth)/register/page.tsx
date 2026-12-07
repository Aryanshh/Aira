"use client";

import * as React from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LanguageToggle } from "@/components/language-toggle";
import { AiraLogo } from "@/components/aira-logo";

export default function RegisterPage() {
  const t = useTranslations("auth");
  const tCommon = useTranslations("common");
  const locale = useLocale();

  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [success] = React.useState(false);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (password.length < 10) {
      setError(t("passwordMinLengthError"));
      return;
    }

    setLoading(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const res = await fetch("/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: normalizedEmail,
          password,
          preferred_language: locale,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata",
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        setError(errorData.detail || "Registration failed. Please try again.");
        setLoading(false);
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

      window.location.href = `/${locale}/elders/new`;
      return;
    } catch {
      setError("An unexpected network error occurred.");
      setLoading(false);
    }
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
              href={`/${locale}/login`}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold text-[#6B5F58] hover:text-[#2B2623] px-3 py-1.5 rounded-full"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t("signInButton")}</span>
            </Link>
            <LanguageToggle />
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#6B5F58]">
              FAMILY CARE CIRCLE
            </span>
            <h1 className="text-[30px] sm:text-[32px] font-black tracking-tight leading-tight text-[#2B2623]">
              {t("registerTitle")}
            </h1>
            <p className="text-sm font-medium text-[#6B5F58]">{tCommon("tagline")}</p>
          </div>

          <Card className="rounded-[36px] p-6 sm:p-8 border-[#EADBCF]/35 shadow-[0_20px_50px_-12px_rgba(90,50,30,0.08)]">
            {success ? (
              <div className="p-4 bg-[#F9E1D9] text-[#B5472F] rounded-[16px] text-center font-bold">
                Account created! Redirecting...
              </div>
            ) : (
              <form onSubmit={handleRegister} className="space-y-4">
                {error && (
                  <div className="p-3.5 bg-[#C62828]/10 text-[#C62828] rounded-[14px] text-sm font-bold border border-[#C62828]/20">
                    {error}
                  </div>
                )}

                <Input
                  label={t("fullNameLabel")}
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Anjali Sharma"
                />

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
                  minLength={10}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min. 10 characters"
                />

                <Button type="submit" className="w-full mt-2" disabled={loading}>
                  {loading ? tCommon("loading") : t("registerButton")}
                </Button>

                <div className="pt-3 text-center text-sm text-[#6B5F58]">
                  {t("alreadyHaveAccount")}{" "}
                  <Link href={`/${locale}/login`} className="font-extrabold text-[#C62828] hover:underline">
                    {t("signInButton")}
                  </Link>
                </div>
              </form>
            )}
          </Card>

          <footer className="text-center text-xs text-[#8C7E77]">
            <p>{tCommon("disclaimer")}</p>
          </footer>
        </div>
      </div>
    </div>
  );
}
