"""In-memory project session store and temporary directory lifecycle manager."""

from __future__ import annotations

import shutil
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from app.core.config import settings


@dataclass
class ProjectSession:
    """Represents a single imported and indexed repository session."""

    project_id: str
    name: str
    source_type: str  # "github" | "zip"
    source_label: str
    workspace_dir: Path
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    last_accessed_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    status: str = "initialized"
    analysis_data: dict[str, Any] = field(default_factory=dict)
    logs: list[dict[str, Any]] = field(default_factory=list)


class SessionStore:
    """Manages active project sessions in memory and cleans up temporary workspaces."""

    def __init__(
        self,
        temp_root: Path | None = None,
        ttl_seconds: int | None = None,
    ) -> None:
        self._sessions: dict[str, ProjectSession] = {}
        self._temp_root = temp_root or settings.workspace_temp_root
        self._ttl_seconds = ttl_seconds if ttl_seconds is not None else settings.session_ttl_seconds

    @property
    def temp_root(self) -> Path:
        return self._temp_root

    def ensure_root(self) -> Path:
        self._temp_root.mkdir(parents=True, exist_ok=True)
        return self._temp_root

    def cleanup_expired(self) -> int:
        """Delete sessions whose inactivity exceeds the configured TTL."""
        if self._ttl_seconds <= 0:
            return 0
        cutoff = datetime.now(timezone.utc) - timedelta(seconds=self._ttl_seconds)
        expired_ids = [
            pid
            for pid, sess in self._sessions.items()
            if sess.last_accessed_at < cutoff
        ]
        for pid in expired_ids:
            self.delete_session(pid)
        return len(expired_ids)

    def create_session(
        self,
        name: str,
        source_type: str,
        source_label: str,
    ) -> ProjectSession:
        """Allocate a unique project ID and isolated working directory."""
        self.cleanup_expired()
        self.ensure_root()
        project_id = uuid.uuid4().hex[:12]
        workspace_dir = self._temp_root / project_id
        workspace_dir.mkdir(parents=True, exist_ok=True)

        session = ProjectSession(
            project_id=project_id,
            name=name,
            source_type=source_type,
            source_label=source_label,
            workspace_dir=workspace_dir,
        )
        self._sessions[project_id] = session
        return session

    def get_session(self, project_id: str) -> ProjectSession | None:
        self.cleanup_expired()
        session = self._sessions.get(project_id)
        if session is not None:
            session.last_accessed_at = datetime.now(timezone.utc)
        return session

    def count(self) -> int:
        self.cleanup_expired()
        return len(self._sessions)

    def delete_session(self, project_id: str) -> bool:
        session = self._sessions.pop(project_id, None)
        if session is None:
            return False
        if session.workspace_dir.exists():
            shutil.rmtree(session.workspace_dir, ignore_errors=True)
        return True

    def cleanup_all(self) -> None:
        """Remove all temporary session directories on shutdown."""
        for project_id in list(self._sessions.keys()):
            self.delete_session(project_id)


session_store = SessionStore()
