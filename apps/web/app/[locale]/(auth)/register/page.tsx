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
    <div className="min-h-screen bg-[#FFF0DF] text-[#292524] flex flex-col">
      <header className="w-full border-b border-[#292524]/[0.08] bg-[#FFF0DF]/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 h-16 sm:h-20 flex justify-between items-center gap-3">
          <Link href={`/${locale}`} className="flex items-center gap-2.5 group">
            <AiraLogo size="sm" className="group-hover:scale-105 cream-transition" />
            <span className="font-bold text-lg tracking-tight text-[#292524]">AIRA</span>
          </Link>
          <div className="flex items-center gap-2.5">
            <Link
              href={`/${locale}/login`}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[#57534E] hover:text-[#292524] px-3 py-1.5 rounded-full"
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
          <div className="text-center space-y-2">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-[-0.025em] leading-[1.1]">
              {t("registerTitle")}
            </h1>
            <p className="text-sm text-[#57534E]">{tCommon("tagline")}</p>
          </div>

          <Card className="p-6 sm:p-7 border-[#292524]/12">
            {success ? (
              <div className="p-4 bg-[#DCFCE7] text-[#15803D] rounded-[12px] text-center font-bold">
                Account created! Redirecting...
              </div>
            ) : (
              <form onSubmit={handleRegister} className="space-y-4">
                {error && (
                  <div className="p-3.5 bg-warning-bg text-warning rounded-[12px] text-sm font-semibold border border-[#B45309]/25">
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

                <div className="pt-3 text-center text-sm text-[#57534E]">
                  {t("alreadyHaveAccount")}{" "}
                  <Link href={`/${locale}/login`} className="font-bold text-[#292524] underline decoration-[#EFABFB] decoration-2 underline-offset-4">
                    {t("signInButton")}
                  </Link>
                </div>
              </form>
            )}
          </Card>

          <footer className="text-center text-xs text-[#78716C]">
            <p>{tCommon("disclaimer")}</p>
          </footer>
        </div>
      </div>
    </div>
  );
}
