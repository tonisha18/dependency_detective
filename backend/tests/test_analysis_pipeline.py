"""Tests for Phase 3, 4, and 6: AST parsing, resolution, graph algorithms, cycles, and impact."""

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


def test_full_js_ts_dependency_analysis_pipeline() -> None:
    repo_files = {
        # Entry point with default, named, namespace, side-effect, and external imports
        "src/main.tsx": """
import React from 'react';
import { formatPrice } from './utils';
import * as api from './api/client.js';
import './styles/reset.css';
import DefaultLogger from './logger';
import { missingHelper } from './doesNotExist';

export function App() {
  return formatPrice(api.fetchTotal()) + DefaultLogger.name;
}
export default App;
""",
        # Index file resolution + re-export
        "src/utils/index.ts": """
export { formatPrice } from './currency';
export * from './math';
""",
        "src/utils/currency.ts": """
import { roundTwo } from './math';
export function formatPrice(n: number): string {
  return '$' + roundTwo(n);
}
""",
        "src/utils/math.ts": """
export const roundTwo = (n: number) => Math.round(n * 100) / 100;
""",
        # TS ESM .js -> .ts resolution
        "src/api/client.ts": """
import DefaultLogger from '../logger';
export function fetchTotal(): number {
  DefaultLogger.log('fetching');
  return 42;
}
""",
        "src/logger.ts": """
export default class Logger {
  static log(msg: string) {
    return msg;
  }
}
""",
        # Non-JS/TS asset referenced by side-effect import
        "src/styles/reset.css": "body { margin: 0; }\n",
        # Circular dependency pair: cycleA <-> cycleB
        "src/cycles/cycleA.ts": """
import { bValue } from './cycleB';
export const aValue = 'a' + bValue;
""",
        "src/cycles/cycleB.ts": """
import { aValue } from './cycleA';
export const bValue = 'b' + aValue;
""",
        # Malformed file handled gracefully without crashing analysis
        "src/broken.js": "export function broken( { return ;",
    }

    zip_bytes = _build_zip(repo_files)

    from app.main import app

    async def _verify() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            upload_resp = await client.post(
                "/api/repository/upload",
                files={"file": ("sample-ts-app.zip", zip_bytes, "application/zip")},
            )
            assert upload_resp.status_code == 200
            summary = upload_resp.json()
            project_id = summary["project_id"]

            assert summary["analyzed_file_count"] == 9
            assert summary["ignored_file_count"] == 1  # reset.css
            assert summary["external_import_count"] == 1  # react
            assert summary["asset_dependency_count"] == 1  # ./styles/reset.css
            assert summary["unresolved_import_count"] == 1  # ./doesNotExist
            assert summary["circular_dependency_count"] == 1

            # Overview endpoint consistency
            overview_resp = await client.get(f"/api/repository/{project_id}/overview")
            assert overview_resp.status_code == 200
            overview = overview_resp.json()
            assert overview["analyzed_file_count"] == 9
            assert overview["external_import_count"] == 1
            assert overview["unique_external_package_count"] == 1
            assert overview["top_external_packages"][0]["package_name"] == "react"
            assert overview["asset_dependency_count"] == 1
            assert overview["unresolved_import_count"] == 1
            assert overview["circular_dependency_count"] == 1
            assert overview["files_in_cycles_count"] == 2
            assert overview["parse_error_count"] == 1

            # Graph endpoint consistency
            graph_resp = await client.get(f"/api/repository/{project_id}/graph")
            assert graph_resp.status_code == 200
            graph = graph_resp.json()
            assert graph["node_count"] == 9
            assert graph["edge_count"] == overview["internal_dependency_edges"]

            node_by_path = {n["path"]: n for n in graph["nodes"]}
            assert node_by_path["src/cycles/cycleA.ts"]["in_cycle"] is True
            assert node_by_path["src/cycles/cycleB.ts"]["in_cycle"] is True
            assert node_by_path["src/main.tsx"]["has_unresolved"] is True
            assert node_by_path["src/broken.js"]["has_parse_error"] is True

            # Cycles endpoint
            cycles_resp = await client.get(f"/api/repository/{project_id}/cycles")
            assert cycles_resp.status_code == 200
            cycles = cycles_resp.json()
            assert cycles["circular_dependency_count"] == 1
            assert cycles["cycles"][0]["cycle_path"] == [
                "src/cycles/cycleA.ts",
                "src/cycles/cycleB.ts",
                "src/cycles/cycleA.ts",
            ]

            # File detail for src/utils/math.ts:
            # Direct dependents: currency.ts and utils/index.ts
            # Transitive dependents: main.tsx (via utils/index.ts)
            math_id = node_by_path["src/utils/math.ts"]["file_id"]
            math_detail_resp = await client.get(
                f"/api/repository/{project_id}/file/{math_id}"
            )
            assert math_detail_resp.status_code == 200
            math_detail = math_detail_resp.json()
            assert math_detail["outgoing_count"] == 0
            assert math_detail["dependent_count"] == 2
            assert math_detail["transitive_dependent_count"] == 3
            assert any(e["name"] == "roundTwo" for e in math_detail["exports"])

            # Impact analysis ("What Breaks If...?") on src/utils/math.ts
            impact_resp = await client.get(
                f"/api/repository/{project_id}/impact/{math_id}",
                params={"action": "remove"},
            )
            assert impact_resp.status_code == 200
            impact = impact_resp.json()
            assert impact["action"] == "remove"
            assert impact["direct_impact_count"] == 2
            assert impact["indirect_impact_count"] == 1
            assert impact["total_potentially_affected"] == 3
            direct_paths = {item["path"] for item in impact["direct_affected"]}
            indirect_paths = {item["path"] for item in impact["indirect_affected"]}
            assert direct_paths == {"src/utils/currency.ts", "src/utils/index.ts"}
            assert indirect_paths == {"src/main.tsx"}
            assert any(
                chain["paths"] == ["src/main.tsx", "src/utils/index.ts", "src/utils/math.ts"]
                for chain in impact["indirect_affected"][0]["chains"]
            )
            assert "Potentially affected" in impact["action_summary"] or "potentially affected" in impact["action_summary"]

            # Clean up session
            await client.delete(f"/api/repository/{project_id}")

    asyncio.run(_verify())


def test_javascript_three_node_cycle_tsconfig_alias_and_impact_actions() -> None:
    repo_files = {
        "tsconfig.json": """
{
  // Allow path aliases
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["src/*"]
    }
  }
}
""",
        "src/entry.jsx": """
import './polyfill';
import Header from '@/components/Header';
import { alpha } from './ring/a.js';
import typeOnlyOrUnused from '@scope/ui-kit';

export function Page() {
  return Header() + alpha();
}
""",
        "src/polyfill.js": "export const ready = true;\n",
        "src/components/Header.jsx": """
import { formatTitle } from '../shared/text';
import { helperTwo } from '../shared/text';

export default function Header() {
  return formatTitle() + helperTwo();
}
""",
        "src/shared/text.js": """
export function formatTitle() { return 'Title'; }
export function helperTwo() { return '2'; }
""",
        # 3-node cycle: a -> b -> c -> a
        "src/ring/a.js": "import { beta } from './b'; export const alpha = () => beta();\n",
        "src/ring/b.js": "import { gamma } from './c'; export const beta = () => gamma();\n",
        "src/ring/c.js": "import { alpha } from './a'; export const gamma = () => alpha();\n",
    }

    zip_bytes = _build_zip(repo_files)
    from app.main import app

    async def _verify() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/repository/upload",
                files={"file": ("js-ring.zip", zip_bytes, "application/zip")},
            )
            assert resp.status_code == 200
            project_id = resp.json()["project_id"]

            graph = (await client.get(f"/api/repository/{project_id}/graph")).json()
            node_by_path = {n["path"]: n for n in graph["nodes"]}

            # Side-effect & tsconfig alias resolved
            entry_detail = (
                await client.get(
                    f"/api/repository/{project_id}/file/{node_by_path['src/entry.jsx']['file_id']}"
                )
            ).json()
            direct_paths = {d["path"] for d in entry_detail["direct_dependencies"]}
            assert direct_paths == {
                "src/polyfill.js",
                "src/components/Header.jsx",
                "src/ring/a.js",
            }
            transitive_paths = {d["path"] for d in entry_detail["transitive_dependencies"]}
            assert "src/shared/text.js" in transitive_paths
            assert "src/ring/b.js" in transitive_paths
            assert "src/ring/c.js" in transitive_paths

            # Multiple imports to same file (src/shared/text.js) aggregated into 1 edge with statement_count=2
            header_id = node_by_path["src/components/Header.jsx"]["file_id"]
            text_id = node_by_path["src/shared/text.js"]["file_id"]
            edge = next(
                e for e in graph["edges"] if e["source"] == header_id and e["target"] == text_id
            )
            assert edge["statement_count"] == 2

            # 3-node cycle detected
            cycles = (await client.get(f"/api/repository/{project_id}/cycles")).json()
            assert cycles["circular_dependency_count"] == 1
            assert cycles["cycles"][0]["length"] == 3
            assert cycles["cycles"][0]["cycle_path"] == [
                "src/ring/a.js",
                "src/ring/b.js",
                "src/ring/c.js",
                "src/ring/a.js",
            ]

            # Modify & Rename impact actions on src/shared/text.js
            for action in ("modify", "rename"):
                impact = (
                    await client.get(
                        f"/api/repository/{project_id}/impact/{text_id}",
                        params={"action": action},
                    )
                ).json()
                assert impact["action"] == action
                assert impact["direct_impact_count"] == 1
                assert impact["indirect_impact_count"] == 1
                assert impact["total_potentially_affected"] == 2
                assert "potentially affected" in impact["action_summary"].lower()

            await client.delete(f"/api/repository/{project_id}")

    asyncio.run(_verify())
