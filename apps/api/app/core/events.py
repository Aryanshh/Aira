import asyncio
import json
import time
import uuid
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Dict, Optional, Set


class SyncEventBroker:
    """
    Lightweight in-process pub-sub broker for real-time SSE synchronization
    between AIRA hardware nodes and Caregiver/Elder web clients.
    """

    def __init__(self) -> None:
        self._subscribers: Set[asyncio.Queue[str]] = set()
        self._version: int = 0

    @property
    def version(self) -> int:
        return self._version

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[asyncio.Queue[str]]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=128)
        self._subscribers.add(q)
        try:
            yield q
        finally:
            self._subscribers.discard(q)

    def publish(
        self,
        event_type: str,
        elder_id: Optional[uuid.UUID | str] = None,
        payload: Optional[Dict[str, Any]] = None,
    ) -> int:
        """Broadcasts a JSON sync event to all connected SSE listeners without blocking."""
        self._version += 1
        data: Dict[str, Any] = {
            "type": event_type,
            "elder_id": str(elder_id) if elder_id else None,
            "version": self._version,
            "timestamp": time.time(),
        }
        if payload:
            data.update(payload)

        msg = f"event: sync\ndata: {json.dumps(data)}\n\n"
        stale: list[asyncio.Queue[str]] = []
        for q in list(self._subscribers):
            try:
                if q.full():
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                q.put_nowait(msg)
            except Exception:
                stale.append(q)
        for q in stale:
            self._subscribers.discard(q)
        return self._version


sync_broker = SyncEventBroker()


def publish_sync_event(
    event_type: str,
    elder_id: Optional[uuid.UUID | str] = None,
    payload: Optional[Dict[str, Any]] = None,
) -> int:
    """Publishes a real-time sync notification across web and hardware SSE streams."""
    return sync_broker.publish(event_type=event_type, elder_id=elder_id, payload=payload)
