"""Application settings and deterministic analysis constraints."""

from __future__ import annotations

import tempfile
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuration for Dependency Detective backend."""

    app_name: str = "Dependency Detective"
    app_version: str = "0.1.0"
    api_prefix: str = "/api"

    # CORS origins for independent frontend dev server
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ]

    # Repository import & safety limits
    max_upload_size_bytes: int = 50 * 1024 * 1024  # 50 MB
    max_extracted_size_bytes: int = 100 * 1024 * 1024  # 100 MB
    max_file_count: int = 5000
    max_single_file_bytes: int = 2 * 1024 * 1024  # 2 MB
    github_download_timeout_seconds: float = 30.0
    session_ttl_seconds: int = 3600  # 1 hour session TTL

    # Supported source extensions
    supported_extensions: tuple[str, ...] = (".js", ".jsx", ".ts", ".tsx")

    # Ignored directories during ingestion and scanning
    ignored_directories: frozenset[str] = frozenset(
        {
            "node_modules",
            ".git",
            "dist",
            "build",
            "coverage",
            ".next",
            ".nuxt",
            ".svelte-kit",
            ".cache",
            ".turbo",
            "vendor",
            ".yarn",
            ".pnpm-store",
            "__pycache__",
            ".venv",
            "venv",
            "out",
        }
    )

    # Temporary workspace root
    workspace_temp_root: Path = Path(tempfile.gettempdir()) / "dependency-detective"

    model_config = SettingsConfigDict(env_prefix="DEP_DETECTIVE_", extra="ignore")


settings = Settings()
