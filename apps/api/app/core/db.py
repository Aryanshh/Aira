from typing import AsyncGenerator
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.config import settings


def _build_engine_config(raw_url: str) -> tuple[str, dict, dict]:
    """
    Normalizes SQLite and PostgreSQL URLs (including Neon/Supabase/Render free tiers)
    so postgresql:// / postgres:// automatically use asyncpg with proper SSL settings.
    """
    url = raw_url.strip()
    if url.startswith("sqlite"):
        return url, {"check_same_thread": False}, {}

    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://"):]

    parsed = urlparse(url)
    query_params = dict(parse_qsl(parsed.query))
    connect_args: dict = {}

    sslmode = query_params.pop("sslmode", "").lower()
    query_params.pop("channel_binding", None)
    if sslmode in ("require", "verify-ca", "verify-full", "prefer") or (
        parsed.hostname and ("neon.tech" in parsed.hostname or "supabase.co" in parsed.hostname)
    ):
        connect_args["ssl"] = "require"

    clean_url = urlunparse(parsed._replace(query=urlencode(query_params)))
    return clean_url, connect_args, {"pool_pre_ping": True, "pool_recycle": 300}


db_url, connect_args, extra_engine_kwargs = _build_engine_config(settings.DATABASE_URL)

engine = create_async_engine(
    db_url,
    echo=False,
    future=True,
    connect_args=connect_args,
    **extra_engine_kwargs,
)

async_session_factory = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency for acquiring an async database session."""
    async with async_session_factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
