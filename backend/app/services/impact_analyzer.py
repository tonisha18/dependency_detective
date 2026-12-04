"""Deterministic change impact analysis ('What Breaks If...?') using reverse graph traversal."""

from __future__ import annotations

from collections import deque
from typing import Literal

import networkx as nx

from app.models.schemas import (
    ImpactAnalysisResponse,
    ImpactChain,
    ImpactedFileItem,
)
from app.services.graph_builder import ProjectAnalysis

MAX_CHAINS_PER_FILE = 3
MAX_CHAIN_DEPTH = 10

STATIC_DISCLAIMER = (
    "Deterministic static dependency analysis only: lists modules with direct or "
    "transitive import/re-export relationships to the selected file. This does not "
    "predict runtime test failures or dynamic behavior."
)


def _action_summary(
    action: Literal["modify", "remove", "rename"],
    target_path: str,
    direct_count: int,
    indirect_count: int,
) -> str:
    total = direct_count + indirect_count
    if total == 0:
        return (
            f"No analyzed internal files depend on '{target_path}'. "
            f"Potentially affected files: 0."
        )

    if action == "modify":
        return (
            f"Modifying '{target_path}' creates dependency impact across {total} "
            f"potentially affected file(s) ({direct_count} direct importer(s), "
            f"{indirect_count} indirect transitive dependent(s)) if exported symbols or "
            f"module behavior change."
        )
    if action == "remove":
        return (
            f"Removing '{target_path}' would leave {direct_count} direct importer(s) "
            f"with unresolved module references and create transitive dependency impact "
            f"across {indirect_count} indirect dependent(s) ({total} potentially affected file(s) total)."
        )
    return (
        f"Renaming or moving '{target_path}' requires updating import specifiers in "
        f"{direct_count} direct importer(s) and affects the dependency chain of "
        f"{indirect_count} indirect dependent(s) ({total} potentially affected file(s) total)."
    )


def _compute_reverse_distances(graph: nx.DiGraph, target_id: str) -> dict[str, int]:
    """BFS on reverse edges from target_id to find shortest dependent distances."""
    reverse_graph = graph.reverse(copy=False)
    distances: dict[str, int] = {}
    visited: set[str] = {target_id}
    queue: deque[tuple[str, int]] = deque([(target_id, 0)])

    while queue:
        current, dist = queue.popleft()
        for pred in sorted(
            reverse_graph.neighbors(current), key=lambda n: graph.nodes[n]["path"]
        ):
            if pred not in visited:
                visited.add(pred)
                distances[pred] = dist + 1
                queue.append((pred, dist + 1))

    return distances


def _find_dependency_chains(
    graph: nx.DiGraph, source_id: str, target_id: str, shortest_dist: int
) -> list[ImpactChain]:
    """Find deterministic simple paths from an affected file down to target_id."""
    cutoff = min(MAX_CHAIN_DEPTH, max(shortest_dist + 2, shortest_dist))
    raw_paths: list[list[str]] = []

    try:
        for path_nodes in nx.all_simple_paths(
            graph, source=source_id, target=target_id, cutoff=cutoff
        ):
            raw_paths.append(list(path_nodes))
            if len(raw_paths) >= 12:
                break
    except nx.NetworkXNoPath:
        raw_paths = []

    raw_paths.sort(key=lambda p: (len(p), [graph.nodes[n]["path"] for n in p]))
    selected = raw_paths[:MAX_CHAINS_PER_FILE]

    return [
        ImpactChain(
            file_ids=chain,
            paths=[graph.nodes[n]["path"] for n in chain],
        )
        for chain in selected
    ]


def analyze_change_impact(
    project_id: str,
    analysis: ProjectAnalysis,
    file_id: str,
    action: Literal["modify", "remove", "rename"] = "modify",
) -> ImpactAnalysisResponse | None:
    """Compute direct and indirect potentially affected files for a given file and action."""
    graph = analysis.graph
    if file_id not in graph:
        return None

    target_attrs = graph.nodes[file_id]
    distances = _compute_reverse_distances(graph, file_id)

    direct_items: list[ImpactedFileItem] = []
    indirect_items: list[ImpactedFileItem] = []

    ordered_affected = sorted(
        distances.items(), key=lambda kv: (kv[1], graph.nodes[kv[0]]["path"])
    )

    for dep_id, dist in ordered_affected:
        attrs = graph.nodes[dep_id]
        dep_types: list[str] = []
        if dist == 1 and graph.has_edge(dep_id, file_id):
            dep_types = list(graph.edges[dep_id, file_id].get("dependency_types", []))

        chains = _find_dependency_chains(graph, dep_id, file_id, dist)
        item = ImpactedFileItem(
            file_id=dep_id,
            name=attrs["name"],
            path=attrs["path"],
            impact_level="direct" if dist == 1 else "indirect",
            distance=dist,
            dependency_types=dep_types,
            chains=chains,
        )
        if dist == 1:
            direct_items.append(item)
        else:
            indirect_items.append(item)

    affected_ids = [item.file_id for item in direct_items] + [
        item.file_id for item in indirect_items
    ]

    return ImpactAnalysisResponse(
        project_id=project_id,
        target_file_id=file_id,
        target_name=target_attrs["name"],
        target_path=target_attrs["path"],
        action=action,
        action_summary=_action_summary(
            action=action,
            target_path=target_attrs["path"],
            direct_count=len(direct_items),
            indirect_count=len(indirect_items),
        ),
        disclaimer=STATIC_DISCLAIMER,
        total_potentially_affected=len(affected_ids),
        direct_impact_count=len(direct_items),
        indirect_impact_count=len(indirect_items),
        direct_affected=direct_items,
        indirect_affected=indirect_items,
        affected_file_ids=affected_ids,
    )
