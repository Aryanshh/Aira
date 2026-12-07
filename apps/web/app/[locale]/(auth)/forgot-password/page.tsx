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
    <div className="min-h-screen bg-[#FFF8F1] text-[#2B2623] flex flex-col">
      <header className="w-full border-b border-[#EADBCF]/30 bg-[#FFF8F1]/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex justify-between items-center">
          <Link href={`/${locale}`} className="flex items-center gap-2.5">
            <AiraLogo size="sm" />
            <span className="font-black text-xl tracking-tight text-[#2B2623]">AIRA</span>
          </Link>
          <LanguageToggle />
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8">
        <Card className="w-full max-w-md rounded-[36px] border-[#EADBCF]/35 p-6 sm:p-8">
          <div className="mb-4">
            <Link
              href={`/${locale}/login`}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#6B5F58] hover:text-[#2B2623]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t("backToLogin")}</span>
            </Link>
          </div>

          <h2 className="text-2xl font-black tracking-tight mb-2">{t("resetPasswordTitle")}</h2>
          <p className="text-sm font-medium text-[#6B5F58] mb-6">
            Enter your email address and we&apos;ll send you a secure link to reset your password.
          </p>

          {submitted ? (
            <div className="p-4 bg-[#EADBCF]/25 text-[#2B2623] border border-[#EADBCF]/40 rounded-[16px] font-bold text-sm">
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
