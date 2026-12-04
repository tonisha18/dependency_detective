"""FastAPI application entrypoint for Dependency Detective."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes_health import router as health_router
from app.api.routes_repository import router as repository_router
from app.core.config import settings
from app.services.session_store import session_store


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Ensure temporary workspace root exists at startup and clean up on shutdown."""
    session_store.ensure_root()
    try:
        yield
    finally:
        session_store.cleanup_all()


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="Deterministic static code dependency analysis engine.",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    application.include_router(health_router, prefix=settings.api_prefix)
    application.include_router(repository_router, prefix=settings.api_prefix)
    return application


app = create_app()
