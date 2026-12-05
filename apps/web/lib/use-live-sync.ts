"use client";

import * as React from "react";

export type SyncEventType =
  | "profile_updated"
  | "dose_updated"
  | "medicine_updated"
  | "contact_updated"
  | "sos_updated"
  | "team_updated"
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
    // Backwards compatibility with existing profile event
    window.addEventListener("aira:profile-updated", () => {
      dispatchToListeners({ type: "profile_updated" });
    });
  }

  // 3. Single shared Server-Sent Events (/api/v1/stream) connection per tab
  if (!sharedEventSource && "EventSource" in window) {
    try {
      const es = new EventSource("/api/v1/stream");
      es.addEventListener("sync", (msg: MessageEvent) => {
        try {
          const parsed = JSON.parse(msg.data) as LiveSyncEvent;
          dispatchToListeners(parsed);
        } catch {
          dispatchToListeners({ type: "all" });
        }
      });
      es.onerror = () => {
        es.close();
        sharedEventSource = null;
        if (!reconnectTimer && listeners.size > 0) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            ensureSharedConnections();
          }, 5000);
        }
      };
      sharedEventSource = es;
    } catch {
      // EventSource unsupported or offline
    }
  }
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
 * alongside a resilient fallback polling interval.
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
  const intervalMs = options?.intervalMs ?? 3000;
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
    const pollTimer = setInterval(() => {
      onSyncRef.current();
    }, intervalMs);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        onSyncRef.current();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      listeners.delete(handler);
      clearInterval(pollTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (listeners.size === 0 && sharedEventSource) {
        sharedEventSource.close();
        sharedEventSource = null;
      }
    };
  }, [enabled, eventTypesKey, intervalMs]);
}
