"use client";

import { useLocale } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "./ui/button";

export function LanguageToggle() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  const toggleLanguage = () => {
    const nextLocale = locale === "en" ? "hi" : "en";
    // Replace leading locale in current path
    const pathWithoutLocale = pathname.replace(`/${locale}`, "") || "/";
    router.push(`/${nextLocale}${pathWithoutLocale}`);
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={toggleLanguage}
      className="font-extrabold text-[11px] sm:text-sm px-2.5 sm:px-3.5 h-8 sm:h-9 rounded-full border-[#EADBCF]/50 bg-white text-[#2B2623] hover:bg-[#EADBCF]/15 flex items-center gap-1 shrink-0"
      aria-label="Toggle language between English and Hindi"
    >
      <span className="hidden sm:inline">🌐</span>
      {locale === "en" ? (
        <>
          <span className="sm:hidden">हिं</span>
          <span className="hidden sm:inline">हिन्दी</span>
        </>
      ) : (
        <span>EN</span>
      )}
    </Button>
  );
}
