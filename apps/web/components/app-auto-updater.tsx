"use client";

import * as React from "react";

interface AppAutoUpdaterProps {
  initialBuildId: string;
}

function isUserEditingField(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select";
}

export function AppAutoUpdater({ initialBuildId }: AppAutoUpdaterProps) {
  React.useEffect(() => {
    if (typeof window === "undefined") return;

    let pendingReload = false;
    let swReg: ServiceWorkerRegistration | null = null;
    const hadController = Boolean(navigator.serviceWorker?.controller);

    const triggerCleanReload = (targetVersion: string) => {
      try {
        if (sessionStorage.getItem("aira_reloaded_build") === targetVersion) {
          return;
        }
        sessionStorage.setItem("aira_reloaded_build", targetVersion);
      } catch {
        // Ignore storage errors in private browsing
      }

      if (isUserEditingField()) {
        pendingReload = true;
        return;
      }
      window.location.reload();
    };

    const checkForUpdates = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }

      // 1. Check for updated Service Worker silently
      if (swReg) {
        swReg.update().catch(() => {});
      }

      // 2. Check live deployment buildId from server
      if (!initialBuildId || initialBuildId === "dev") return;
      try {
        const res = await fetch("/api/app-version", {
          cache: "no-store",
          headers: { "Cache-Control": "no-cache" },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: string };
        const serverId = data?.buildId;
        if (serverId && serverId !== "dev" && serverId !== initialBuildId) {
          triggerCleanReload(serverId);
        }
      } catch {
        // Offline or transient error — ignore cleanly
      }
    };

    // Register Service Worker globally with updateViaCache: "none"
    let onControllerChange: (() => void) | null = null;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then((reg) => {
          swReg = reg;
          reg.update().catch(() => {});
        })
        .catch(() => {});

      onControllerChange = () => {
        if (hadController) {
          triggerCleanReload(`sw-${Date.now()}`);
        }
      };
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    }

    const onWakeCheck = () => {
      if (pendingReload && !isUserEditingField()) {
        window.location.reload();
        return;
      }
      checkForUpdates();
    };

    const intervalId = setInterval(checkForUpdates, 45000);
    window.addEventListener("focus", onWakeCheck);
    window.addEventListener("pageshow", onWakeCheck);
    window.addEventListener("online", onWakeCheck);
    document.addEventListener("visibilitychange", onWakeCheck);

    // Run once shortly after hydration
    const initialTimer = setTimeout(checkForUpdates, 3500);

    return () => {
      clearInterval(intervalId);
      clearTimeout(initialTimer);
      window.removeEventListener("focus", onWakeCheck);
      window.removeEventListener("pageshow", onWakeCheck);
      window.removeEventListener("online", onWakeCheck);
      document.removeEventListener("visibilitychange", onWakeCheck);
      if ("serviceWorker" in navigator && onControllerChange) {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      }
    };
  }, [initialBuildId]);

  return null;
}
