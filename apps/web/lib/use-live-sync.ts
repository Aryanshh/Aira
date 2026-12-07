"use client";

import * as React from "react";

export type SyncEventType =
  | "profile_updated"
  | "dose_updated"
  | "medicine_updated"
  | "contact_updated"
  | "sos_updated"
  | "team_updated"
  | "device_status"
  | "notification_updated"
  | "all";

export interface LiveSyncEvent {
  type: SyncEventType | string;
  elder_id?: string | null;
  version?: number;
  timestamp?: number;
  [key: string]: unknown;
}

type SyncListener = (event: LiveSyncEvent) => void;

const listeners = new Set<SyncListener>();
let sharedEventSource: EventSource | null = null;
let isSseConnected = false;
let sseFailureCount = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let sharedBroadcast: BroadcastChannel | null = null;
let windowListenerBound = false;

function dispatchToListeners(evt: LiveSyncEvent) {
  listeners.forEach((fn) => {
    try {
      fn(evt);
    } catch {
      // Ignore individual listener errors so other subscribers still fire
    }
  });
}

function ensureSharedConnections() {
  if (typeof window === "undefined") return;

  // 1. Cross-tab BroadcastChannel
  if (!sharedBroadcast && "BroadcastChannel" in window) {
    try {
      sharedBroadcast = new BroadcastChannel("aira_sync");
      sharedBroadcast.onmessage = (event) => {
        if (event.data && event.data.type) {
          dispatchToListeners(event.data as LiveSyncEvent);
        }
      };
    } catch {
      // BroadcastChannel unsupported
    }
  }

  // 2. Same-tab CustomEvent bus
  if (!windowListenerBound) {
    windowListenerBound = true;
    window.addEventListener("aira:sync", (e: Event) => {
      const detail = (e as CustomEvent<LiveSyncEvent>).detail;
      if (detail?.type) dispatchToListeners(detail);
    });
    window.addEventListener("aira:profile-updated", () => {
      dispatchToListeners({ type: "profile_updated" });
    });
  }

  // 3. Single shared Server-Sent Events (/api/v1/stream) connection per tab
  if (!sharedEventSource && !reconnectTimer && "EventSource" in window) {
    try {
      const es = new EventSource("/api/v1/stream");
      es.addEventListener("connected", () => {
        isSseConnected = true;
        sseFailureCount = 0;
      });
      es.addEventListener("ping", () => {
        isSseConnected = true;
        sseFailureCount = 0;
      });
      es.addEventListener("sync", (msg: MessageEvent) => {
        isSseConnected = true;
        sseFailureCount = 0;
        try {
          const parsed = JSON.parse(msg.data) as LiveSyncEvent;
          dispatchToListeners(parsed);
        } catch {
          dispatchToListeners({ type: "all" });
        }
      });
      es.onerror = () => {
        isSseConnected = false;
        sseFailureCount += 1;
        es.close();
        sharedEventSource = null;
        if (!reconnectTimer && listeners.size > 0) {
          // Back off cleanly (5s -> 15s -> 30s -> 60s) if endpoint is unavailable
          const delay = Math.min(60000, 5000 * Math.pow(2, Math.min(sseFailureCount - 1, 3)));
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            ensureSharedConnections();
          }, delay);
        }
      };
      sharedEventSource = es;
    } catch {
      isSseConnected = false;
    }
  }
}

/**
 * Updates React state only when JSON-serialized data actually changes,
 * preventing needless re-renders or spinner flashes on background polls.
 */
export function setStateIfChanged<T>(
  setter: React.Dispatch<React.SetStateAction<T>>,
  nextValue: T
) {
  setter((prev) => {
    try {
      if (JSON.stringify(prev) === JSON.stringify(nextValue)) {
        return prev;
      }
    } catch {
      // Fallback to updating state if unserializable
    }
    return nextValue;
  });
}

/**
 * Broadcasts an optimistic mutation across the current tab and sibling browser tabs.
 */
export function emitLocalSync(
  type: SyncEventType,
  elderId?: string | null,
  extra?: Record<string, unknown>
) {
  if (typeof window === "undefined") return;
  const detail: LiveSyncEvent = {
    type,
    elder_id: elderId || null,
    timestamp: Date.now() / 1000,
    ...extra,
  };
  window.dispatchEvent(new CustomEvent("aira:sync", { detail }));
  if (type === "profile_updated") {
    window.dispatchEvent(new CustomEvent("aira:profile-updated", { detail: extra }));
  }
  try {
    const bc = new BroadcastChannel("aira_sync");
    bc.postMessage(detail);
    bc.close();
  } catch {
    // Ignore
  }
}

/**
 * Subscribes a component or page to instant SSE + BroadcastChannel updates
 * alongside a low-noise fallback poll when the tab is visible.
 */
export function useLiveSync(
  onSync: (event?: LiveSyncEvent) => void,
  options?: {
    eventTypes?: SyncEventType[];
    intervalMs?: number;
    enabled?: boolean;
  }
) {
  const onSyncRef = React.useRef(onSync);
  onSyncRef.current = onSync;

  const eventTypesKey = options?.eventTypes ? options.eventTypes.join(",") : "all";
  const baseIntervalMs = Math.max(options?.intervalMs ?? 5000, 4000);
  const enabled = options?.enabled ?? true;

  React.useEffect(() => {
    if (!enabled) return;
    ensureSharedConnections();

    const allowed = eventTypesKey === "all" ? null : new Set(eventTypesKey.split(","));
    const handler: SyncListener = (evt) => {
      if (!allowed || evt.type === "all" || allowed.has(evt.type)) {
        onSyncRef.current(evt);
      }
    };

    listeners.add(handler);

    // Slow down polling when SSE push is healthy; skip when tab is hidden
    let lastPollAt = Date.now();
    const pollTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      const effectiveInterval = isSseConnected ? Math.max(baseIntervalMs * 3, 15000) : baseIntervalMs;
      if (Date.now() - lastPollAt >= effectiveInterval) {
        lastPollAt = Date.now();
        onSyncRef.current();
      }
    }, Math.min(baseIntervalMs, 5000));

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        lastPollAt = Date.now();
        ensureSharedConnections();
        onSyncRef.current();
      }
    };
    const handleWakeup = () => {
      lastPollAt = Date.now();
      ensureSharedConnections();
      onSyncRef.current();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleWakeup);
    window.addEventListener("pageshow", handleWakeup);
    window.addEventListener("online", handleWakeup);

    return () => {
      listeners.delete(handler);
      clearInterval(pollTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleWakeup);
      window.removeEventListener("pageshow", handleWakeup);
      window.removeEventListener("online", handleWakeup);
      if (listeners.size === 0) {
        if (sharedEventSource) {
          sharedEventSource.close();
          sharedEventSource = null;
        }
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        isSseConnected = false;
      }
    };
  }, [enabled, eventTypesKey, baseIntervalMs]);
}
