import asyncio
from contextlib import asynccontextmanager
from typing import AsyncGenerator
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from app.config import settings
from app.core.db import engine
from app.core.errors import register_error_handlers
from app.core.events import sync_broker
from app.core.logging import logger, setup_logging
import app.models  # Ensure all model tables are registered in Base.metadata
from app.models import Base
from app.routers.auth import router as auth_router
from app.routers.elders import router as elders_router
from app.routers.health import router as health_router
from app.routers.medicines import router as medicines_router
from app.routers.status import router as status_router
from app.routers.sos import router as sos_router
from app.routers.notifications import router as notifications_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    logger.info("aira_api_starting", env=settings.APP_ENV)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    if settings.AUTO_SEED_ON_STARTUP and settings.APP_ENV != "test":
        try:
            from app.core.db import async_session_factory
            from app.core.seed import seed_development_data
            async with async_session_factory() as session:
                await seed_development_data(session)
        except Exception as e:
            logger.error("seeding_failed", error=str(e))
    yield
    logger.info("aira_api_shutting_down")
    if settings.APP_ENV != "test":
        await engine.dispose()


app = FastAPI(
    title="AIRA Care API",
    version="0.1.0",
    description="Care that listens. Companionship that cares.",
    lifespan=lifespan,
)

# CORS configuration (supports wildcard via regex when credentials are enabled)
_raw_origins = [o.strip() for o in settings.WEB_ORIGIN.split(",") if o.strip()]
if "*" in _raw_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"https?://.*",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
else:
    if "http://localhost:3000" not in _raw_origins:
        _raw_origins.append("http://localhost:3000")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_raw_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

# Error handlers
register_error_handlers(app)

# Include Routers
app.include_router(health_router)
app.include_router(auth_router)
app.include_router(elders_router)
app.include_router(medicines_router)
app.include_router(status_router)
app.include_router(sos_router)
app.include_router(notifications_router)


@app.get("/api/v1/stream")
async def sse_stream() -> StreamingResponse:
    """Server-Sent Events stream for real-time hardware <-> web synchronization."""
    async def event_generator() -> AsyncGenerator[str, None]:
        yield f"event: connected\ndata: {{\"status\": \"connected\", \"version\": {sync_broker.version}}}\n\n"
        async with sync_broker.subscribe() as queue:
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield msg
                except asyncio.TimeoutError:
                    yield f"event: ping\ndata: {{\"version\": {sync_broker.version}}}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
