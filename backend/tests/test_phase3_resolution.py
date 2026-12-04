"""Phase 3 tests: alias resolution (nested tsconfig, jsconfig, vite.config), assets, and graph integrity."""

from __future__ import annotations

import asyncio
import io
import zipfile

import httpx


def _build_zip(files: dict[str, str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path, content in files.items():
            zf.writestr(path, content.encode("utf-8"))
    return buf.getvalue()


def test_nested_tsconfig_aliases_assets_and_graph_integrity() -> None:
    """Verify nested frontend/tsconfig.json @/* aliases, CSS/JSON assets, cycles, and isolated nodes."""
    repo_files = {
        "package.json": '{"name": "monorepo", "private": true}',
        "frontend/tsconfig.json": """
{
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  }
}
""",
        "frontend/src/app/layout.tsx": """
import React from 'react';
import './globals.css';
import logo from '@/assets/logo.svg';
import { AuthProvider } from '@/context/AuthContext';
import { Button } from '@/components/ui';
import { missingMod } from '@/components/missingFile';

export default function Layout() {
  return AuthProvider() + Button() + logo;
}
""",
        "frontend/src/app/globals.css": "body { margin: 0; }\n",
        "frontend/src/assets/logo.svg": "<svg></svg>\n",
        "frontend/src/context/AuthContext.tsx": """
import React, { createContext } from 'react';
import { fetchUser } from '@/lib/api';

export function AuthProvider() {
  return fetchUser() + String(createContext);
}
""",
        "frontend/src/lib/api.ts": """
import { User } from './types';
export function fetchUser(): User {
  return { id: '1' };
}
""",
        "frontend/src/lib/types.ts": "export interface User { id: string; }\n",
        "frontend/src/components/ui/index.ts": "export { Button } from './Button';\n",
        "frontend/src/components/ui/Button.tsx": """
import './Button.css';
export function Button() { return 'btn'; }
""",
        "frontend/src/components/ui/Button.css": ".btn { color: black; }\n",
        # Circular import pair
        "frontend/src/cycles/ping.ts": "import { pong } from '@/cycles/pong'; export const ping = () => pong();\n",
        "frontend/src/cycles/pong.ts": "import { ping } from './ping'; export const pong = () => ping();\n",
        # Isolated file with no internal connections
        "frontend/src/isolated.ts": "export const standalone = 42;\n",
        # Same filename in two directories (must never collide or duplicate)
        "frontend/src/components/Viewer.tsx": "export { default } from './cottage/Viewer';\n",
        "frontend/src/components/cottage/Viewer.tsx": "export default function Viewer() { return 'view'; }\n",
    }

    zip_bytes = _build_zip(repo_files)
    from app.main import app

    async def _verify() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/repository/upload",
                files={"file": ("alias-monorepo.zip", zip_bytes, "application/zip")},
            )
            assert resp.status_code == 200
            summary = resp.json()
            pid = summary["project_id"]

            # 11 JS/TS source files total (globals.css, logo.svg, Button.css, package.json, tsconfig.json ignored from source nodes)
            assert summary["analyzed_file_count"] == 11
            # Aliases: @/context/AuthContext, @/components/ui, @/lib/api, @/cycles/pong -> 4 resolved aliases
            assert summary["resolved_alias_count"] == 4
            # External packages: only 'react' (imported in layout.tsx and AuthContext.tsx), NOT '@/...'!
            assert summary["external_import_count"] == 2
            # Assets: ./globals.css, @/assets/logo.svg, ./Button.css -> 3 non-code assets
            assert summary["asset_dependency_count"] == 3
            # Only @/components/missingFile is genuinely unresolved
            assert summary["unresolved_import_count"] == 1
            assert summary["circular_dependency_count"] == 1

            overview = (await client.get(f"/api/repository/{pid}/overview")).json()
            ext_names = [p["package_name"] for p in overview["top_external_packages"]]
            assert ext_names == ["react"]  # aliases were NOT misclassified as external!

            # Graph integrity checks
            graph = (await client.get(f"/api/repository/{pid}/graph")).json()
            assert graph["node_count"] == 11
            assert graph["edge_count"] == overview["internal_dependency_edges"]
            node_ids = [n["file_id"] for n in graph["nodes"]]
            assert len(node_ids) == len(set(node_ids))

            edge_pairs = [(e["source"], e["target"]) for e in graph["edges"]]
            assert len(edge_pairs) == len(set(edge_pairs))  # no duplicate edges

            # Isolated node remains present
            by_path = {n["path"]: n for n in graph["nodes"]}
            assert "frontend/src/isolated.ts" in by_path
            assert by_path["frontend/src/isolated.ts"]["outgoing_count"] == 0
            assert by_path["frontend/src/isolated.ts"]["dependent_count"] == 0

            # Most connected files has no duplicates
            connected_ids = [c["file_id"] for c in overview["most_connected_files"]]
            assert len(connected_ids) == len(set(connected_ids))

            # Transitive dependencies & transitive dependents on AuthContext.tsx
            auth_id = by_path["frontend/src/context/AuthContext.tsx"]["file_id"]
            auth_detail = (await client.get(f"/api/repository/{pid}/file/{auth_id}")).json()
            assert {d["path"] for d in auth_detail["direct_dependencies"]} == {"frontend/src/lib/api.ts"}
            assert {d["path"] for d in auth_detail["reverse_dependencies"]} == {"frontend/src/app/layout.tsx"}
            assert {d["path"] for d in auth_detail["transitive_dependencies"]} == {
                "frontend/src/lib/api.ts",
                "frontend/src/lib/types.ts",
            }
            assert {d["path"] for d in auth_detail["transitive_dependents"]} == {
                "frontend/src/app/layout.tsx"
            }

            await client.delete(f"/api/repository/{pid}")

    asyncio.run(_verify())


def test_jsconfig_and_vite_config_aliases_resolve_internally() -> None:
    """Verify jsconfig.json paths and vite.config.ts resolve.alias resolve internal files."""
    repo_files = {
        "jsconfig.json": """
{
  "compilerOptions": {
    "baseUrl": "src",
    "paths": {
      "@utils/*": ["utils/*"]
    }
  }
}
""",
        "vite.config.ts": """
import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@components': path.resolve(__dirname, 'src/components')
    }
  }
});
""",
        "src/main.jsx": """
import { formatDate } from '@utils/date';
import Card from '@components/Card';

export function Main() { return Card() + formatDate(); }
""",
        "src/utils/date.js": "export const formatDate = () => '2026';\n",
        "src/components/Card.jsx": "export default function Card() { return 'card'; }\n",
    }

    zip_bytes = _build_zip(repo_files)
    from app.main import app

    async def _verify() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/repository/upload",
                files={"file": ("vite-jsconfig.zip", zip_bytes, "application/zip")},
            )
            assert resp.status_code == 200
            summary = resp.json()
            pid = summary["project_id"]

            assert summary["resolved_alias_count"] == 2
            assert summary["unresolved_import_count"] == 0

            overview = (await client.get(f"/api/repository/{pid}/overview")).json()
            ext_pkgs = {p["package_name"] for p in overview["top_external_packages"]}
            assert "@utils" not in ext_pkgs
            assert "@components" not in ext_pkgs
            assert ext_pkgs == {"vite", "node:path"}

            await client.delete(f"/api/repository/{pid}")

    asyncio.run(_verify())
