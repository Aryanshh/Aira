"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, CheckCircle2, Clock, Volume2, VolumeX, X } from "lucide-react";

import { useElder } from "@/components/elder-context";
import { emitLocalSync, setStateIfChanged, useLiveSync } from "@/lib/use-live-sync";
import {
  isSosSirenPlaying,
  playSosPulse,
  startContinuousSosSiren,
  stopSosSiren,
} from "@/lib/audio-alerts";

interface SosAttempt {
  id: string;
  contact_name: string;
  channel: string;
  round: number;
  status: string;
  sent_at: string | null;
}

interface ActiveSosEvent {
  id: string;
  elder_id: string;
  source: string;
  client_event_id: string;
  status: string;
  escalation_state: string;
  press_count: number;
  triggered_at: string;
  handled_at: string | null;
  handled_by: string | null;
  attempts: SosAttempt[];
}

export function SosLiveBanner() {
  const { selectedElder } = useElder();
  const elderId = selectedElder?.id;
  const locale = useLocale();
  const t = useTranslations("sos");
  const tCommon = useTranslations("common");

  const [activeSos, setActiveSos] = React.useState<ActiveSosEvent | null>(null);
  const [isResolving, setIsResolving] = React.useState(false);
  const [showResolveModal, setShowResolveModal] = React.useState(false);
  const [resolveNote, setResolveNote] = React.useState("");
  const [resolveError, setResolveError] = React.useState<string | null>(null);
  const [isSirenMuted, setIsSirenMuted] = React.useState(false);
  const prevSosIdRef = React.useRef<string | null>(null);

  const handleToggleSiren = () => {
    if (isSirenMuted || !isSosSirenPlaying()) {
      startContinuousSosSiren();
      setIsSirenMuted(false);
    } else {
      stopSosSiren();
      setIsSirenMuted(true);
    }
  };

  const fetchActiveSos = React.useCallback(async () => {
    if (!elderId) {
      setActiveSos(null);
      stopSosSiren();
      return;
    }
    try {
      const res = await fetch(`/api/v1/elders/${elderId}/sos/active`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.status === "active") {
          setStateIfChanged(setActiveSos, data);
          // Sound continuous emergency siren if this is a newly arrived active SOS
          if (prevSosIdRef.current !== data.id) {
            prevSosIdRef.current = data.id;
            setIsSirenMuted(false);
            startContinuousSosSiren();
          }
        } else {
          setActiveSos((prev) => (prev === null ? prev : null));
          if (prevSosIdRef.current !== null) {
            prevSosIdRef.current = null;
            stopSosSiren();
          }
        }
      }
    } catch {
      // Ignore background network transient
    }
  }, [elderId]);

  React.useEffect(() => {
    fetchActiveSos();
    return () => {
      stopSosSiren();
    };
  }, [fetchActiveSos]);

  useLiveSync(fetchActiveSos, {
    eventTypes: ["sos_updated"],
    intervalMs: 4000,
    enabled: Boolean(elderId),
  });

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSos) return;

    setIsResolving(true);
    setResolveError(null);
    try {
      const res = await fetch(`/api/v1/sos/${activeSos.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: resolveNote.trim() || undefined }),
      });

      if (!res.ok) {
        throw new Error(t("resolveFailed"));
      }

      stopSosSiren();
      setShowResolveModal(false);
      setResolveNote("");
      setActiveSos(null);
      prevSosIdRef.current = null;
      emitLocalSync("sos_updated", selectedElder?.id);
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : t("resolveFailed"));
    } finally {
      setIsResolving(false);
    }
  };

  if (!activeSos) return null;

  const triggeredTimeStr = new Date(activeSos.triggered_at).toLocaleTimeString(
    locale === "hi" ? "hi-IN" : "en-US",
    { hour: "2-digit", minute: "2-digit" }
  );

  return (
    <>
      <div
        role="alert"
        aria-live="assertive"
        className="w-full bg-emergency text-white px-4 py-3 shadow-md border-b-2 border-red-700 animate-pulse-gentle sticky top-16 z-30"
      >
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0 animate-bounce">
              <AlertCircle className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-wide uppercase text-sm sm:text-base">
                  {t("liveBannerTitle")}
                </span>
                <span className="bg-white/25 text-white font-mono text-xs px-2 py-0.5 rounded-full font-semibold">
                  {t("pressCountBadge", { count: activeSos.press_count })}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-white/90">
                {t("liveBannerSubtitle", {
                  name: selectedElder?.preferred_name || selectedElder?.full_name || "",
                  time: triggeredTimeStr,
                  source: activeSos.source === "device" ? t("sourceDevice") : t("sourceWeb"),
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            <button
              type="button"
              onClick={handleToggleSiren}
              title={isSirenMuted ? t("testSirenButton") : t("stopSirenButton")}
              aria-label={isSirenMuted ? t("testSirenButton") : t("stopSirenButton")}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all ${
                !isSirenMuted
                  ? "bg-white text-emergency animate-pulse shadow-xs"
                  : "bg-white/15 text-white hover:bg-white/25"
              }`}
            >
              {!isSirenMuted ? (
                <>
                  <Volume2 className="w-4 h-4 animate-bounce" />
                  <span>{locale === "hi" ? "सायरन बंद करें" : "Mute Siren"}</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4" />
                  <span>{locale === "hi" ? "सायरन बजाएं" : "Play Siren"}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowResolveModal(true)}
              className="bg-white text-emergency hover:bg-red-50 font-bold text-sm px-4 py-2 rounded-xl shadow-xs transition-all active:scale-95 flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{t("markHandledButton")}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Modal: Mark SOS as Handled */}
      {showResolveModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-surface rounded-2xl max-w-md w-full p-6 shadow-2xl border border-border">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div className="flex items-center gap-2 text-emergency">
                <CheckCircle2 className="w-6 h-6" />
                <h2 className="text-lg font-bold text-text-primary">
                  {t("resolveModalTitle")}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowResolveModal(false)}
                className="text-text-muted hover:text-text-primary p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-text-secondary mb-4">
              {t("resolveModalDesc", {
                name: selectedElder?.preferred_name || selectedElder?.full_name || "",
              })}
            </p>

            {resolveError && (
              <div className="p-3 bg-red-50 text-emergency text-sm rounded-xl mb-4 border border-red-200">
                {resolveError}
              </div>
            )}

            <form onSubmit={handleResolve} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-text-secondary mb-1">
                  {t("resolveNoteLabel")}
                </label>
                <textarea
                  rows={3}
                  value={resolveNote}
                  onChange={(e) => setResolveNote(e.target.value)}
                  placeholder={t("resolveNotePlaceholder")}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowResolveModal(false)}
                  disabled={isResolving}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-text-secondary hover:bg-surface-muted transition-colors"
                >
                  {tCommon("cancel")}
                </button>
                <button
                  type="submit"
                  disabled={isResolving}
                  className="px-5 py-2 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors disabled:opacity-50"
                >
                  {isResolving ? tCommon("loading") : t("confirmHandledButton")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
