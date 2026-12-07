"use client";

import * as React from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { AlertTriangle, CheckCircle2, MessageSquare, Package } from "lucide-react";

import { useElder } from "@/components/elder-context";
import { emitLocalSync, setStateIfChanged, useLiveSync } from "@/lib/use-live-sync";

interface MedicineStockItem {
  id: string;
  name: string;
  strength?: string | null;
  status: string;
  as_needed: boolean;
  stock_quantity: number;
  dose_unit: string;
  refill_threshold_days: number;
  days_remaining?: number | null;
}

export function RestockAlertBanner() {
  const { selectedElder } = useElder();
  const elderId = selectedElder?.id;
  const locale = useLocale();
  const [lowStockMeds, setLowStockMeds] = React.useState<MedicineStockItem[]>([]);
  const [ordering, setOrdering] = React.useState(false);
  const [orderNotice, setOrderNotice] = React.useState<string | null>(null);

  const fetchLowStock = React.useCallback(async () => {
    if (!elderId) {
      setLowStockMeds([]);
      return;
    }
    try {
      const res = await fetch(`/api/v1/elders/${elderId}/medicines`);
      if (!res.ok) return;
      const meds: MedicineStockItem[] = await res.json();
      const filtered = meds.filter((m) => {
        if (m.status !== "active") return false;
        const lowByDays =
          m.days_remaining !== null &&
          m.days_remaining !== undefined &&
          m.days_remaining <= m.refill_threshold_days;
        const lowByQty = !m.as_needed && Number(m.stock_quantity) <= 0;
        return lowByDays || lowByQty;
      });
      setStateIfChanged(setLowStockMeds, filtered);
    } catch {
      // Ignore background network transient
    }
  }, [elderId]);

  React.useEffect(() => {
    setOrderNotice(null);
    fetchLowStock();
  }, [fetchLowStock]);

  useLiveSync(fetchLowStock, {
    eventTypes: ["medicine_updated", "dose_updated", "profile_updated"],
    intervalMs: 8000,
    enabled: Boolean(elderId),
  });

  if (!elderId || lowStockMeds.length === 0) return null;

  const medLabels = lowStockMeds.map((m) => (m.strength ? `${m.name} (${m.strength})` : m.name));
  const elderName = selectedElder?.preferred_name || selectedElder?.full_name || "Elder";
  const whatsappText = encodeURIComponent(
    `Hello Vasundhra Medicos, please prepare a medicine restock order for ${elderName}: ${medLabels.join(", ")}. Thank you!`
  );

  const handleOrderVasundhra = async () => {
    if (!elderId || ordering) return;
    setOrdering(true);
    try {
      const res = await fetch(`/api/v1/elders/${elderId}/medicines/restock-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pharmacy_name: "Vasundhra Medicos",
          medicines: medLabels,
          source: "web",
        }),
      });
      if (res.ok) {
        setOrderNotice(
          locale === "hi"
            ? `वसुंधरा मेडिकोस के लिए ऑर्डर अलर्ट तैयार किया गया: ${medLabels.join(", ")}`
            : `Restock message queued for Vasundhra Medicos: ${medLabels.join(", ")}`
        );
        emitLocalSync("medicine_updated", elderId);
      }
    } catch {
      // Ignored
    } finally {
      setOrdering(false);
    }
  };

  return (
    <div className="bg-white border-b border-[#EADBCF]/35 text-[#2B2623]">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[#C62828]/10 text-[#C62828] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="text-xs sm:text-sm min-w-0">
            <span className="font-extrabold text-[#2B2623]">
              {locale === "hi" ? "दवाई रीस्टॉक अलर्ट:" : "Medicine Restock Alert:"}
            </span>{" "}
            <span className="font-semibold text-[#6B5F58]">
              {lowStockMeds
                .map((m) => {
                  const name = m.strength ? `${m.name} ${m.strength}` : m.name;
                  const days = m.days_remaining ?? 0;
                  return locale === "hi"
                    ? `${name} (${days} दिन शेष, ${m.stock_quantity} ${m.dose_unit})`
                    : `${name} (${days}d left, ${m.stock_quantity} ${m.dose_unit})`;
                })
                .join(" • ")}
            </span>
            {orderNotice && (
              <p className="text-xs font-extrabold text-[#B5472F] flex items-center gap-1 mt-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{orderNotice}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={handleOrderVasundhra}
            disabled={ordering}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#C62828] text-white hover:bg-[#B71C1C] disabled:opacity-60 text-xs font-extrabold medical-transition"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>
              {ordering
                ? locale === "hi"
                  ? "भेजा जा रहा है..."
                  : "Sending..."
                : locale === "hi"
                ? "वसुंधरा मेडिकोस को ऑर्डर भेजें"
                : "Message Vasundhra Medicos"}
            </span>
          </button>

          <a
            href={`https://wa.me/?text=${whatsappText}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#B5472F] text-white hover:bg-[#983823] text-xs font-extrabold medical-transition"
          >
            <span>WhatsApp</span>
          </a>

          <Link
            href={`/${locale}/medicines`}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#EADBCF]/50 text-[#2B2623] hover:bg-[#FFF8F1] text-xs font-bold medical-transition"
          >
            <Package className="w-3.5 h-3.5" />
            <span>{locale === "hi" ? "स्टॉक देखें" : "View Stock"}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
