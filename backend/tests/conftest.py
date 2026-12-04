"""Pytest fixtures for clean session isolation."""

from __future__ import annotations

from collections.abc import Iterator

import pytest

from app.services.session_store import session_store


@pytest.fixture(autouse=True)
def clean_session_store() -> Iterator[None]:
    """Ensure every test starts and ends with an empty session store."""
    session_store.cleanup_all()
    yield
    session_store.cleanup_all()
