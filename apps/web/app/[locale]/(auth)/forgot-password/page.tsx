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

export default function ForgotPasswordPage() {
  const t = useTranslations("auth");
  const tCommon = useTranslations("common");
  const locale = useLocale();

  const [email, setEmail] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      await fetch("/api/v1/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      setSubmitted(true);
    } catch {
      setSubmitted(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF0DF] text-[#292524] flex flex-col">
      <header className="w-full border-b border-[#292524]/[0.08] bg-[#FFF0DF]/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 h-16 sm:h-20 flex justify-between items-center">
          <Link href={`/${locale}`} className="flex items-center gap-2.5">
            <AiraLogo size="sm" />
            <span className="font-bold text-lg tracking-tight text-[#292524]">AIRA</span>
          </Link>
          <LanguageToggle />
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8">
        <Card className="w-full max-w-md border-[#292524]/12 p-6 sm:p-7">
          <div className="mb-4">
            <Link
              href={`/${locale}/login`}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#57534E] hover:text-[#292524]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t("backToLogin")}</span>
            </Link>
          </div>

          <h2 className="text-2xl font-bold tracking-tight mb-2">{t("resetPasswordTitle")}</h2>
          <p className="text-sm text-[#57534E] mb-6">
            Enter your email address and we&apos;ll send you a secure link to reset your password.
          </p>

          {submitted ? (
            <div className="p-4 bg-[#F5D0FE]/60 text-[#292524] border border-[#292524]/10 rounded-[12px] font-semibold text-sm">
              If an account exists for this email, you will receive a reset link shortly.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label={t("emailLabel")}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? tCommon("loading") : t("sendResetLink")}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
