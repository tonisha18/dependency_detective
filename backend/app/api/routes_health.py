"""Health check endpoint."""

from __future__ import annotations

from functools import lru_cache
import platform
import shutil
import subprocess
from datetime import datetime, timezone

from fastapi import APIRouter

from app.core.config import settings
from app.models.schemas import HealthResponse
from app.services.session_store import session_store

router = APIRouter(tags=["health"])


@lru_cache(maxsize=1)
def _check_node_runtime() -> tuple[bool, str | None]:
    """Check whether Node.js is available for JS/TS AST parsing in later phases."""
    node_path = shutil.which("node")
    if not node_path:
        return False, None
    try:
        completed = subprocess.run(
            [node_path, "--version"],
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        if completed.returncode == 0:
            return True, completed.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return False, None


@router.get("/health", response_model=HealthResponse)
async def get_health() -> HealthResponse:
    """Return service readiness, runtime capabilities, and active session count."""
    node_available, node_version = _check_node_runtime()
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        timestamp=datetime.now(timezone.utc),
        python_version=platform.python_version(),
        node_available=node_available,
        node_version=node_version,
        active_sessions=session_store.count(),
        supported_languages=["JavaScript (.js, .jsx)", "TypeScript (.ts, .tsx)"],
    )
