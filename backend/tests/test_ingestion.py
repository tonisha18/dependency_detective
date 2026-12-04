"""Tests for Phase 2 repository ingestion, safe ZIP extraction, indexing, and cleanup."""

from __future__ import annotations

import asyncio
import io
import json
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest

from app.main import app
from app.services.ingestion import IngestionError, parse_github_url
from app.services.session_store import SessionStore, session_store


def _build_zip_bytes(entries: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path, content in entries.items():
            zf.writestr(path, content)
    return buf.getvalue()


def test_zip_upload_filters_files_and_strips_single_root() -> None:
    zip_bytes = _build_zip_bytes(
        {
            "my-repo-main/src/index.ts": b"import './utils/math';\n",
            "my-repo-main/src/utils/math.ts": b"export const add = (a: number, b: number) => a + b;\n",
            "my-repo-main/README.md": b"# Demo\n",
            "my-repo-main/node_modules/pkg/index.js": b"module.exports = {};\n",
            "my-repo-main/.git/HEAD": b"ref: refs/heads/main\n",
        }
    )

    async def _run() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/repository/upload",
                files={"file": ("my-repo.zip", zip_bytes, "application/zip")},
            )
            assert resp.status_code == 200
            data = resp.json()
            assert data["name"] == "my-repo"
            assert data["source_type"] == "zip"
            assert data["analyzed_file_count"] == 2
            assert data["ignored_file_count"] == 1

            project_id = data["project_id"]
            files_resp = await client.get(f"/api/repository/{project_id}/files")
            assert files_resp.status_code == 200
            files_data = files_resp.json()

            analyzed_paths = [f["path"] for f in files_data["analyzed_files"]]
            assert sorted(analyzed_paths) == ["src/index.ts", "src/utils/math.ts"]
            ignored_paths = [f["path"] for f in files_data["ignored_files"]]
            assert ignored_paths == ["README.md"]

            del_resp = await client.delete(f"/api/repository/{project_id}")
            assert del_resp.status_code == 200
            assert session_store.get_session(project_id) is None

    asyncio.run(_run())


def test_zip_upload_rejects_path_traversal() -> None:
    malicious_zip = _build_zip_bytes({"../outside.js": b"console.log('pwn');"})

    async def _run() -> httpx.Response:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.post(
                "/api/repository/upload",
                files={"file": ("evil.zip", malicious_zip, "application/zip")},
            )

    resp = asyncio.run(_run())
    assert resp.status_code == 400
    assert "traversal" in resp.json()["detail"].lower()


def test_zip_upload_rejects_invalid_archive() -> None:
    async def _run() -> httpx.Response:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.post(
                "/api/repository/upload",
                files={"file": ("broken.zip", b"not-a-zip-archive", "application/zip")},
            )

    resp = asyncio.run(_run())
    assert resp.status_code == 400
    assert "zip" in resp.json()["detail"].lower()


@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "http://github.com/owner/repo",
        "https://gitlab.com/owner/repo",
        "https://github.com/only-owner",
        "https://user:pass@github.com/owner/repo",
        "https://github.com/owner/repo?foo=bar",
        "https://github.com/owner/../etc",
    ],
)
def test_invalid_github_urls_rejected(bad_url: str) -> None:
    with pytest.raises(IngestionError):
        parse_github_url(bad_url)


def test_github_endpoint_rejects_invalid_url() -> None:
    async def _run() -> httpx.Response:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.post(
                "/api/repository/github",
                json={"url": "https://example.com/owner/repo"},
            )

    resp = asyncio.run(_run())
    assert resp.status_code == 400


def test_phase2_indexing_tree_overview_line_counts_and_cleanup() -> None:
    zip_bytes = _build_zip_bytes(
        {
            "src/index.ts": b"import './app';\nexport const version = 1;\n",
            "src/app.tsx": b"export function App() {\n  return null;\n}\n",
            "src/legacy/util.js": b"export const x = 1;\n",
            "src/legacy/Button.jsx": b"export const Button = () => <button />;\n",
            "src/nested/deep/index.ts": b"export const deep = true;\n",
            "public/vendor.min.js": b"console.log(1);",
            "README.md": b"# Project\n",
            "node_modules/dep/index.js": b"module.exports = {};\n",
            "vendor/pkg/lib.js": b"module.exports = {};\n",
            ".next/cache/chunk.js": b"console.log('cache');\n",
        }
    )

    async def _run() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/repository/upload",
                files={"file": ("phase2-sample.zip", zip_bytes, "application/zip")},
            )
            assert resp.status_code == 200
            data = resp.json()
            project_id = data["project_id"]
            session = session_store.get_session(project_id)
            assert session is not None
            workspace_dir = session.workspace_dir
            assert workspace_dir.exists()

            # Ensure no server filesystem path is leaked in API payloads
            raw_json = json.dumps(data)
            assert str(workspace_dir) not in raw_json

            assert data["analyzed_file_count"] == 5
            assert data["ignored_file_count"] == 2  # README.md + public/vendor.min.js
            assert data["js_file_count"] == 1
            assert data["jsx_file_count"] == 1
            assert data["ts_file_count"] == 2
            assert data["tsx_file_count"] == 1
            assert data["total_size_bytes"] > 0
            assert "import_timestamp" in data

            # Tree endpoint check
            tree_resp = await client.get(f"/api/repository/{project_id}/tree")
            assert tree_resp.status_code == 200
            tree_data = tree_resp.json()
            assert tree_data["analyzed_file_count"] == 5
            top_names = {node["name"]: node for node in tree_data["tree"]}
            assert top_names["node_modules"]["ignore_reason"] == "ignored_directory"
            assert top_names["vendor"]["ignore_reason"] == "ignored_directory"
            assert top_names[".next"]["ignore_reason"] == "ignored_directory"

            # Overview endpoint check
            overview_resp = await client.get(f"/api/repository/{project_id}/overview")
            assert overview_resp.status_code == 200
            overview = overview_resp.json()
            assert overview["total_files_scanned"] == 7
            assert overview["analyzed_file_count"] == 5
            assert overview["ignored_file_count"] == 2
            assert overview["js_file_count"] == 1
            assert overview["jsx_file_count"] == 1
            assert overview["ts_file_count"] == 2
            assert overview["tsx_file_count"] == 1

            # Line count & file detail check
            files_resp = await client.get(f"/api/repository/{project_id}/files")
            assert files_resp.status_code == 200
            by_path = {f["path"]: f for f in files_resp.json()["analyzed_files"]}
            assert by_path["src/app.tsx"]["line_count"] == 3
            assert by_path["src/index.ts"]["line_count"] == 2

            app_id = by_path["src/app.tsx"]["file_id"]
            detail_resp = await client.get(f"/api/repository/{project_id}/file/{app_id}")
            assert detail_resp.status_code == 200
            assert detail_resp.json()["line_count"] == 3

            # Delete removes workspace directory from disk
            del_resp = await client.delete(f"/api/repository/{project_id}")
            assert del_resp.status_code == 200
            assert not workspace_dir.exists()

    asyncio.run(_run())


def test_session_store_ttl_expiration_cleans_temp_workspace(tmp_path: Path) -> None:
    store = SessionStore(temp_root=tmp_path, ttl_seconds=60)
    sess = store.create_session(name="ttl-repo", source_type="zip", source_label="ttl.zip")
    ws = sess.workspace_dir
    assert ws.exists()

    sess.last_accessed_at = datetime.now(timezone.utc) - timedelta(seconds=120)
    assert store.get_session(sess.project_id) is None
    assert not ws.exists()
