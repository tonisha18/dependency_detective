"""Dependency graph construction and deterministic NetworkX algorithms."""

from __future__ import annotations

import posixpath
from collections import Counter, defaultdict, deque
from dataclasses import dataclass, field

import networkx as nx

from app.models.schemas import (
    AssetDependencyRecord,
    ConnectedFileMetric,
    CycleFileRef,
    DependencyCycleItem,
    ExportSymbolInfo,
    ExternalPackageMetric,
    FileDetailResponse,
    FileTreeNode,
    GraphEdgeItem,
    GraphNodeItem,
    ImportStatementInfo,
    RelatedFileRef,
    UnresolvedImportRecord,
)
from app.services.file_filter import ScanResult
from app.services.parser import ParsedFileResult
from app.services.resolver import ResolvedDependency

MAX_REPORTED_CYCLES = 200


@dataclass
class ProjectAnalysis:
    """Complete deterministic analysis state for an imported repository."""

    scan: ScanResult
    parsed_files: dict[str, ParsedFileResult]
    resolved_dependencies: list[ResolvedDependency]
    graph: nx.DiGraph
    imports_by_file: dict[str, list[ImportStatementInfo]] = field(default_factory=dict)
    exports_by_file: dict[str, list[ExportSymbolInfo]] = field(default_factory=dict)
    cycle_file_ids: set[str] = field(default_factory=set)
    cycle_edges: set[tuple[str, str]] = field(default_factory=set)
    cycles: list[DependencyCycleItem] = field(default_factory=list)
    cycles_truncated: bool = False
    asset_dependencies: list[AssetDependencyRecord] = field(default_factory=list)
    unresolved_imports: list[UnresolvedImportRecord] = field(default_factory=list)
    external_package_metrics: list[ExternalPackageMetric] = field(default_factory=list)
    external_import_count: int = 0
    internal_import_statements: int = 0
    resolved_alias_count: int = 0
    parse_error_count: int = 0


def _bfs_distances(graph: nx.DiGraph, start_id: str) -> dict[str, int]:
    """Compute shortest directed distances from start_id to all reachable nodes (excluding start_id)."""
    distances: dict[str, int] = {}
    queue: deque[tuple[str, int]] = deque([(start_id, 0)])
    visited: set[str] = {start_id}

    while queue:
        current, dist = queue.popleft()
        for neighbor in graph.neighbors(current):
            if neighbor not in visited:
                visited.add(neighbor)
                distances[neighbor] = dist + 1
                queue.append((neighbor, dist + 1))

    return distances


def _annotate_tree_nodes(
    nodes: list[FileTreeNode],
    graph: nx.DiGraph,
    cycle_file_ids: set[str],
    unresolved_by_file: dict[str, int],
) -> None:
    """Update hierarchical tree file nodes with dependency counts and warning flags."""
    for node in nodes:
        if node.kind == "file" and node.status == "analyzed" and node.file_id:
            out_deg = int(graph.out_degree(node.file_id)) if node.file_id in graph else 0
            unresolved_cnt = unresolved_by_file.get(node.file_id, 0)
            node.dependency_count = out_deg
            node.has_dependencies = out_deg > 0 or unresolved_cnt > 0
            node.in_cycle = node.file_id in cycle_file_ids
            node.has_unresolved = unresolved_cnt > 0
        elif node.children:
            _annotate_tree_nodes(node.children, graph, cycle_file_ids, unresolved_by_file)


def build_dependency_graph(
    scan: ScanResult,
    parsed_files: dict[str, ParsedFileResult],
    resolved_deps: list[ResolvedDependency],
) -> ProjectAnalysis:
    """Build directed dependency graph and compute cycles and statistics."""
    graph = nx.DiGraph()

    for file_id, record in sorted(scan.analyzed_records.items(), key=lambda kv: kv[1].rel_path):
        parsed = parsed_files.get(file_id)
        graph.add_node(
            file_id,
            name=record.name,
            path=record.rel_path,
            directory=posixpath.dirname(record.rel_path) or ".",
            extension=record.extension,
            size_bytes=record.size_bytes,
            line_count=record.line_count,
            parse_error=parsed.parse_error if parsed else None,
        )

    imports_by_file: dict[str, list[ImportStatementInfo]] = defaultdict(list)
    exports_by_file: dict[str, list[ExportSymbolInfo]] = defaultdict(list)
    edge_agg: dict[tuple[str, str], dict[str, object]] = {}

    asset_records: list[AssetDependencyRecord] = []
    unresolved_records: list[UnresolvedImportRecord] = []
    unresolved_by_file: Counter[str] = Counter()
    external_by_file: Counter[str] = Counter()
    package_import_counts: Counter[str] = Counter()
    package_files: dict[str, set[str]] = defaultdict(set)

    external_import_count = 0
    internal_import_statements = 0
    resolved_alias_count = 0
    parse_error_count = 0

    for file_id, parsed in parsed_files.items():
        if parsed.parse_error:
            parse_error_count += 1
        exports_by_file[file_id] = [
            ExportSymbolInfo(name=exp.name, kind=exp.kind, line=exp.line)
            for exp in parsed.exports
        ]

    for dep in resolved_deps:
        stmt = ImportStatementInfo(
            module_specifier=dep.module_specifier,
            dependency_type=dep.dependency_type,
            specifiers=dep.specifiers,
            is_type_only=dep.is_type_only,
            line=dep.line,
            category=dep.category,  # type: ignore[arg-type]
            resolution_status=dep.resolution_status,  # type: ignore[arg-type]
            resolution_method=dep.resolution_method,
            is_alias=dep.is_alias,
            target_file_id=dep.target_file_id,
            target_path=dep.target_path,
            package_name=dep.package_name,
            resolution_note=dep.resolution_note,
        )
        imports_by_file[dep.source_file_id].append(stmt)

        if dep.category == "external":
            external_import_count += 1
            external_by_file[dep.source_file_id] += 1
            pkg = dep.package_name or dep.module_specifier
            package_import_counts[pkg] += 1
            package_files[pkg].add(dep.source_file_id)
        elif dep.category == "asset" and dep.target_path:
            asset_records.append(
                AssetDependencyRecord(
                    source_file_id=dep.source_file_id,
                    source_path=dep.source_path,
                    module_specifier=dep.module_specifier,
                    target_path=dep.target_path,
                    asset_type=dep.asset_type or "asset",
                    line=dep.line,
                )
            )
        elif dep.resolution_status == "unresolved":
            unresolved_by_file[dep.source_file_id] += 1
            unresolved_records.append(
                UnresolvedImportRecord(
                    source_file_id=dep.source_file_id,
                    source_path=dep.source_path,
                    module_specifier=dep.module_specifier,
                    dependency_type=dep.dependency_type,
                    line=dep.line,
                    resolution_note=dep.resolution_note,
                )
            )
        elif dep.resolution_status == "resolved" and dep.target_file_id:
            internal_import_statements += 1
            if dep.is_alias:
                resolved_alias_count += 1
            key = (dep.source_file_id, dep.target_file_id)
            if key not in edge_agg:
                edge_agg[key] = {
                    "dependency_types": [],
                    "specifiers": [],
                    "statement_count": 0,
                }
            bucket = edge_agg[key]
            dep_types: list[str] = bucket["dependency_types"]  # type: ignore[assignment]
            if dep.dependency_type not in dep_types:
                dep_types.append(dep.dependency_type)
            specs: list[str] = bucket["specifiers"]  # type: ignore[assignment]
            for s in dep.specifiers:
                if s not in specs:
                    specs.append(s)
            bucket["statement_count"] = int(bucket["statement_count"]) + 1  # type: ignore[arg-type]

    for (src_id, tgt_id), meta in edge_agg.items():
        graph.add_edge(
            src_id,
            tgt_id,
            dependency_types=meta["dependency_types"],
            specifiers=meta["specifiers"],
            statement_count=meta["statement_count"],
        )

    # Detect all SCCs participating in cycles in O(V + E)
    cycle_file_ids: set[str] = set()
    cycle_edges: set[tuple[str, str]] = set()
    for scc in nx.strongly_connected_components(graph):
        if len(scc) > 1:
            cycle_file_ids.update(scc)
            for u in scc:
                for v in graph.successors(u):
                    if v in scc:
                        cycle_edges.add((u, v))
        elif len(scc) == 1:
            only_node = next(iter(scc))
            if graph.has_edge(only_node, only_node):
                cycle_file_ids.add(only_node)
                cycle_edges.add((only_node, only_node))

    # Enumerate simple cycles deterministically with a safety cap
    raw_cycles: list[list[str]] = []
    cycles_truncated = False
    for idx, cyc in enumerate(nx.simple_cycles(graph)):
        if idx >= MAX_REPORTED_CYCLES:
            cycles_truncated = True
            break
        # Rotate cycle to start at lexicographically smallest path for determinism
        min_pos = min(range(len(cyc)), key=lambda i: graph.nodes[cyc[i]]["path"])
        rotated = cyc[min_pos:] + cyc[:min_pos]
        raw_cycles.append(rotated)

    raw_cycles.sort(
        key=lambda cyc: (len(cyc), [graph.nodes[fid]["path"] for fid in cyc])
    )

    cycle_items: list[DependencyCycleItem] = []
    for idx, cyc in enumerate(raw_cycles, start=1):
        refs = [
            CycleFileRef(
                file_id=fid,
                name=graph.nodes[fid]["name"],
                path=graph.nodes[fid]["path"],
            )
            for fid in cyc
        ]
        cycle_path = [graph.nodes[fid]["path"] for fid in cyc] + [
            graph.nodes[cyc[0]]["path"]
        ]
        cycle_items.append(
            DependencyCycleItem(
                cycle_id=f"cycle-{idx}",
                length=len(cyc),
                files=refs,
                cycle_path=cycle_path,
            )
        )

    # Annotate FileEntry list and tree nodes
    for file_entry in scan.analyzed_files:
        fid = file_entry.file_id
        out_deg = int(graph.out_degree(fid))
        in_deg = int(graph.in_degree(fid))
        unresolved_cnt = unresolved_by_file.get(fid, 0)
        file_entry.dependency_count = out_deg
        file_entry.dependent_count = in_deg
        file_entry.has_dependencies = out_deg > 0 or unresolved_cnt > 0
        file_entry.in_cycle = fid in cycle_file_ids
        file_entry.has_unresolved = unresolved_cnt > 0
        file_entry.parse_error = graph.nodes[fid].get("parse_error")

    _annotate_tree_nodes(scan.tree, graph, cycle_file_ids, unresolved_by_file)

    # Store external count per node for graph node serialization
    for fid in graph.nodes:
        graph.nodes[fid]["external_import_count"] = external_by_file.get(fid, 0)

    ext_metrics = [
        ExternalPackageMetric(
            package_name=pkg,
            import_count=cnt,
            importing_file_count=len(package_files[pkg]),
        )
        for pkg, cnt in sorted(
            package_import_counts.items(), key=lambda kv: (-kv[1], kv[0])
        )
    ]

    return ProjectAnalysis(
        scan=scan,
        parsed_files=parsed_files,
        resolved_dependencies=resolved_deps,
        graph=graph,
        imports_by_file=dict(imports_by_file),
        exports_by_file=dict(exports_by_file),
        cycle_file_ids=cycle_file_ids,
        cycle_edges=cycle_edges,
        cycles=cycle_items,
        cycles_truncated=cycles_truncated,
        asset_dependencies=asset_records,
        unresolved_imports=unresolved_records,
        external_package_metrics=ext_metrics,
        external_import_count=external_import_count,
        internal_import_statements=internal_import_statements,
        resolved_alias_count=resolved_alias_count,
        parse_error_count=parse_error_count,
    )


def build_graph_payload(analysis: ProjectAnalysis) -> tuple[list[GraphNodeItem], list[GraphEdgeItem]]:
    """Serialize NetworkX graph into deterministic node and edge lists."""
    graph = analysis.graph
    unresolved_files = {rec.source_file_id for rec in analysis.unresolved_imports}

    nodes: list[GraphNodeItem] = []
    for fid in sorted(graph.nodes, key=lambda n: graph.nodes[n]["path"]):
        attrs = graph.nodes[fid]
        nodes.append(
            GraphNodeItem(
                file_id=fid,
                name=attrs["name"],
                path=attrs["path"],
                directory=attrs["directory"],
                extension=attrs["extension"],
                outgoing_count=int(graph.out_degree(fid)),
                dependent_count=int(graph.in_degree(fid)),
                in_cycle=fid in analysis.cycle_file_ids,
                has_unresolved=fid in unresolved_files,
                has_parse_error=bool(attrs.get("parse_error")),
                external_import_count=int(attrs.get("external_import_count", 0)),
            )
        )

    edges: list[GraphEdgeItem] = []
    for src, tgt in sorted(
        graph.edges,
        key=lambda e: (graph.nodes[e[0]]["path"], graph.nodes[e[1]]["path"]),
    ):
        edge_attrs = graph.edges[src, tgt]
        edges.append(
            GraphEdgeItem(
                id=f"{src}->{tgt}",
                source=src,
                target=tgt,
                dependency_types=list(edge_attrs.get("dependency_types", [])),
                specifiers=list(edge_attrs.get("specifiers", [])),
                statement_count=int(edge_attrs.get("statement_count", 1)),
                is_cycle_edge=(src, tgt) in analysis.cycle_edges,
            )
        )

    return nodes, edges


def get_most_connected_files(
    analysis: ProjectAnalysis, limit: int = 10
) -> list[ConnectedFileMetric]:
    """Return files ranked by total internal connections (incoming + outgoing)."""
    graph = analysis.graph
    metrics: list[ConnectedFileMetric] = []
    for fid in graph.nodes:
        out_deg = int(graph.out_degree(fid))
        in_deg = int(graph.in_degree(fid))
        total = out_deg + in_deg
        if total == 0:
            continue
        metrics.append(
            ConnectedFileMetric(
                file_id=fid,
                name=graph.nodes[fid]["name"],
                path=graph.nodes[fid]["path"],
                outgoing_count=out_deg,
                dependent_count=in_deg,
                total_connections=total,
                in_cycle=fid in analysis.cycle_file_ids,
            )
        )

    metrics.sort(key=lambda m: (-m.total_connections, -m.dependent_count, m.path))
    return metrics[:limit]


def build_file_detail(
    project_id: str, analysis: ProjectAnalysis, file_id: str
) -> FileDetailResponse | None:
    """Build complete direct, reverse, and transitive details for a single file."""
    graph = analysis.graph
    if file_id not in graph:
        return None

    attrs = graph.nodes[file_id]
    direct_deps = [
        RelatedFileRef(
            file_id=nbr,
            name=graph.nodes[nbr]["name"],
            path=graph.nodes[nbr]["path"],
            depth=1,
            dependency_types=list(graph.edges[file_id, nbr].get("dependency_types", [])),
        )
        for nbr in sorted(graph.successors(file_id), key=lambda n: graph.nodes[n]["path"])
    ]

    reverse_deps = [
        RelatedFileRef(
            file_id=pred,
            name=graph.nodes[pred]["name"],
            path=graph.nodes[pred]["path"],
            depth=1,
            dependency_types=list(graph.edges[pred, file_id].get("dependency_types", [])),
        )
        for pred in sorted(graph.predecessors(file_id), key=lambda n: graph.nodes[n]["path"])
    ]

    forward_distances = _bfs_distances(graph, file_id)
    transitive_deps = [
        RelatedFileRef(
            file_id=target_id,
            name=graph.nodes[target_id]["name"],
            path=graph.nodes[target_id]["path"],
            depth=depth,
        )
        for target_id, depth in sorted(
            forward_distances.items(), key=lambda kv: (kv[1], graph.nodes[kv[0]]["path"])
        )
    ]

    reverse_graph = graph.reverse(copy=False)
    reverse_distances = _bfs_distances(reverse_graph, file_id)
    transitive_dependents = [
        RelatedFileRef(
            file_id=dep_id,
            name=graph.nodes[dep_id]["name"],
            path=graph.nodes[dep_id]["path"],
            depth=depth,
        )
        for dep_id, depth in sorted(
            reverse_distances.items(), key=lambda kv: (kv[1], graph.nodes[kv[0]]["path"])
        )
    ]

    unresolved_files = {rec.source_file_id for rec in analysis.unresolved_imports}

    return FileDetailResponse(
        project_id=project_id,
        file_id=file_id,
        name=attrs["name"],
        path=attrs["path"],
        extension=attrs["extension"],
        size_bytes=attrs["size_bytes"],
        line_count=attrs.get("line_count", 0),
        outgoing_count=len(direct_deps),
        dependent_count=len(reverse_deps),
        transitive_dependency_count=len(transitive_deps),
        transitive_dependent_count=len(reverse_distances),
        in_cycle=file_id in analysis.cycle_file_ids,
        has_unresolved=file_id in unresolved_files,
        parse_error=attrs.get("parse_error"),
        direct_dependencies=direct_deps,
        reverse_dependencies=reverse_deps,
        transitive_dependencies=transitive_deps,
        transitive_dependents=transitive_dependents,
        import_statements=analysis.imports_by_file.get(file_id, []),
        exports=analysis.exports_by_file.get(file_id, []),
    )
