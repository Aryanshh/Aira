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
    <div className="bg-amber-50 border-b border-amber-300 text-amber-950">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-800 shrink-0 mt-0.5 sm:mt-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="text-xs sm:text-sm min-w-0">
            <span className="font-bold">
              {locale === "hi" ? "दवाई रीस्टॉक अलर्ट:" : "Medicine Restock Alert:"}
            </span>{" "}
            <span className="font-medium">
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
              <p className="text-xs font-bold text-emerald-800 flex items-center gap-1 mt-1">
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 text-white hover:bg-amber-800 disabled:opacity-60 text-xs font-bold transition-colors shadow-xs"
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] text-white hover:bg-[#128C7E] text-xs font-bold transition-colors shadow-xs"
          >
            <span>WhatsApp</span>
          </a>

          <Link
            href={`/${locale}/medicines`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/80 border border-amber-300 text-amber-900 hover:bg-white text-xs font-bold transition-colors"
          >
            <Package className="w-3.5 h-3.5" />
            <span>{locale === "hi" ? "स्टॉक देखें" : "View Stock"}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
