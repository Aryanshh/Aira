"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";

import { AiraLogo } from "@/components/aira-logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function ElderQrLoginPage() {
  const t = useTranslations("auth");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!token) {
      setError(t("loginFailed"));
      setLoading(false);
      return;
    }

    const performQrLogin = async () => {
      try {
        const res = await fetch("/api/v1/auth/elder/qr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });

        if (res.ok) {
          router.push(`/${locale}/elder`);
        } else {
          setError(t("loginFailed"));
          setLoading(false);
        }
      } catch {
        setError(t("loginFailed"));
        setLoading(false);
      }
    };

    performQrLogin();
  }, [token, router, locale, t]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FFF8F1] flex flex-col items-center justify-center p-6 text-center">
        <div className="medical-hero-card p-8 max-w-xs w-full flex flex-col items-center">
          <AiraLogo size="lg" animateHeartbeat={true} className="mb-4" />
          <h1 className="text-xl font-black text-[#2B2623]">{tCommon("loading")}</h1>
          <p className="text-sm font-medium text-[#6B5F58] mt-1">{t("welcome")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FFF8F1] flex flex-col items-center justify-center p-6">
      <Card className="max-w-md w-full rounded-[36px] p-8 text-center border-[#EADBCF]/35">
        <div className="w-12 h-12 rounded-full bg-[#C62828]/10 text-[#C62828] flex items-center justify-center mx-auto mb-4">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-black text-[#2B2623] mb-2">
          {error || t("loginFailed")}
        </h1>
        <p className="text-sm font-medium text-[#6B5F58] mb-6 leading-relaxed">
          {t("scanQrPrompt")}
        </p>
        <Link href={`/${locale}/login?tab=elder`}>
          <Button className="w-full">{t("backToLogin")}</Button>
        </Link>
      </Card>
    </div>
  );
}
