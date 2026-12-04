"""Health endpoint and app initialization tests."""

import asyncio

import httpx

from app.main import app


def test_health_endpoint_returns_ok() -> None:
    async def _call() -> httpx.Response:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get("/api/health")

    response = asyncio.run(_call())

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "Dependency Detective"
    assert payload["version"] == "0.1.0"
    assert "python_version" in payload
    assert "node_available" in payload
    assert payload["active_sessions"] == 0
    assert payload["supported_languages"] == [
        "JavaScript (.js, .jsx)",
        "TypeScript (.ts, .tsx)",
    ]
