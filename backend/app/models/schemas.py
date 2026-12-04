"""Pydantic schemas for Dependency Detective REST API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Health check response returned by GET /api/health."""

    status: Literal["ok", "degraded"]
    service: str
    version: str
    timestamp: datetime
    python_version: str
    node_available: bool
    node_version: str | None = None
    active_sessions: int = Field(ge=0)
    supported_languages: list[str]


class AnalysisLogEntry(BaseModel):
    """Structured analysis log or warning entry."""

    timestamp: datetime
    level: Literal["info", "warn", "error"]
    message: str


class GitHubImportRequest(BaseModel):
    """Request body for importing a public GitHub repository."""

    url: str = Field(..., min_length=1, max_length=500)


class FileEntry(BaseModel):
    """Metadata for a single scanned file."""

    file_id: str
    name: str
    path: str
    extension: str
    size_bytes: int = Field(ge=0)
    line_count: int = Field(default=0, ge=0)
    status: Literal["analyzed", "ignored"]
    ignore_reason: str | None = None
    has_dependencies: bool = False
    dependency_count: int = Field(default=0, ge=0)
    dependent_count: int = Field(default=0, ge=0)
    in_cycle: bool = False
    has_unresolved: bool = False
    parse_error: str | None = None


class FileTreeNode(BaseModel):
    """Hierarchical folder or file node for Repository Explorer."""

    id: str
    name: str
    path: str
    kind: Literal["directory", "file"]
    status: Literal["analyzed", "ignored"]
    ignore_reason: str | None = None
    extension: str | None = None
    size_bytes: int = Field(default=0, ge=0)
    line_count: int = Field(default=0, ge=0)
    file_id: str | None = None
    has_dependencies: bool = False
    dependency_count: int = Field(default=0, ge=0)
    in_cycle: bool = False
    has_unresolved: bool = False
    children: list[FileTreeNode] = Field(default_factory=list)


FileTreeNode.model_rebuild()


class RepositoryImportResponse(BaseModel):
    """Response returned after importing and indexing a repository."""

    project_id: str
    name: str
    source_type: Literal["github", "zip"]
    source_label: str
    import_timestamp: datetime
    status: str
    total_files_scanned: int = Field(ge=0)
    analyzed_file_count: int = Field(ge=0)
    ignored_file_count: int = Field(ge=0)
    js_file_count: int = Field(default=0, ge=0)
    jsx_file_count: int = Field(default=0, ge=0)
    ts_file_count: int = Field(default=0, ge=0)
    tsx_file_count: int = Field(default=0, ge=0)
    total_size_bytes: int = Field(default=0, ge=0)
    supported_source_size_bytes: int = Field(default=0, ge=0)
    internal_dependency_count: int = Field(default=0, ge=0)
    resolved_alias_count: int = Field(default=0, ge=0)
    external_import_count: int = Field(default=0, ge=0)
    asset_dependency_count: int = Field(default=0, ge=0)
    unresolved_import_count: int = Field(default=0, ge=0)
    circular_dependency_count: int = Field(default=0, ge=0)
    logs: list[AnalysisLogEntry] = Field(default_factory=list)


class RepositoryTreeResponse(BaseModel):
    """Hierarchical repository directory tree."""

    project_id: str
    name: str
    total_files_scanned: int = Field(ge=0)
    analyzed_file_count: int = Field(ge=0)
    ignored_file_count: int = Field(ge=0)
    tree: list[FileTreeNode]


class RepositoryFilesResponse(BaseModel):
    """Hierarchical repository structure and flat file inventories."""

    project_id: str
    name: str
    total_files_scanned: int = Field(ge=0)
    analyzed_file_count: int = Field(ge=0)
    ignored_file_count: int = Field(ge=0)
    tree: list[FileTreeNode]
    analyzed_files: list[FileEntry]
    ignored_files: list[FileEntry]


class ImportStatementInfo(BaseModel):
    """Single parsed import or re-export statement with resolution metadata."""

    module_specifier: str
    dependency_type: str
    specifiers: list[str] = Field(default_factory=list)
    is_type_only: bool = False
    line: int = Field(ge=1)
    category: Literal["internal", "external", "asset"]
    resolution_status: Literal["resolved", "unresolved", "external", "asset"]
    resolution_method: str | None = None
    is_alias: bool = False
    target_file_id: str | None = None
    target_path: str | None = None
    package_name: str | None = None
    resolution_note: str | None = None


class ExportSymbolInfo(BaseModel):
    """Single parsed export declaration."""

    name: str
    kind: str
    line: int = Field(ge=1)


class RelatedFileRef(BaseModel):
    """Reference to a direct, reverse, or transitive dependency file."""

    file_id: str
    name: str
    path: str
    depth: int = Field(default=1, ge=1)
    dependency_types: list[str] = Field(default_factory=list)


class FileDetailResponse(BaseModel):
    """Detailed dependency and export inspection for a single analyzed file."""

    project_id: str
    file_id: str
    name: str
    path: str
    extension: str
    size_bytes: int = Field(ge=0)
    line_count: int = Field(default=0, ge=0)
    outgoing_count: int = Field(ge=0)
    dependent_count: int = Field(ge=0)
    transitive_dependency_count: int = Field(ge=0)
    transitive_dependent_count: int = Field(ge=0)
    in_cycle: bool = False
    has_unresolved: bool = False
    parse_error: str | None = None
    direct_dependencies: list[RelatedFileRef]
    reverse_dependencies: list[RelatedFileRef]
    transitive_dependencies: list[RelatedFileRef]
    transitive_dependents: list[RelatedFileRef] = Field(default_factory=list)
    import_statements: list[ImportStatementInfo]
    exports: list[ExportSymbolInfo]


class GraphNodeItem(BaseModel):
    """Node payload for dependency graph visualization."""

    file_id: str
    name: str
    path: str
    directory: str
    extension: str
    outgoing_count: int = Field(ge=0)
    dependent_count: int = Field(ge=0)
    in_cycle: bool = False
    has_unresolved: bool = False
    has_parse_error: bool = False
    external_import_count: int = Field(default=0, ge=0)


class GraphEdgeItem(BaseModel):
    """Directed edge payload for dependency graph visualization."""

    id: str
    source: str
    target: str
    dependency_types: list[str]
    specifiers: list[str] = Field(default_factory=list)
    statement_count: int = Field(ge=1)
    is_cycle_edge: bool = False


class RepositoryGraphResponse(BaseModel):
    """Complete internal dependency graph."""

    project_id: str
    name: str
    node_count: int = Field(ge=0)
    edge_count: int = Field(ge=0)
    nodes: list[GraphNodeItem]
    edges: list[GraphEdgeItem]


class ConnectedFileMetric(BaseModel):
    """Summary metrics for highly connected files."""

    file_id: str
    name: str
    path: str
    outgoing_count: int = Field(ge=0)
    dependent_count: int = Field(ge=0)
    total_connections: int = Field(ge=0)
    in_cycle: bool = False


class ExternalPackageMetric(BaseModel):
    """Aggregated usage count for an external npm/builtin package."""

    package_name: str
    import_count: int = Field(ge=1)
    importing_file_count: int = Field(ge=1)


class AssetDependencyRecord(BaseModel):
    """Non-code local or aliased asset dependency (CSS, SCSS, SVG, images, fonts, JSON)."""

    source_file_id: str
    source_path: str
    module_specifier: str
    target_path: str
    asset_type: str
    line: int = Field(ge=1)


class UnresolvedImportRecord(BaseModel):
    """Unresolved internal import warning record."""

    source_file_id: str
    source_path: str
    module_specifier: str
    dependency_type: str
    line: int = Field(ge=1)
    resolution_note: str | None = None


class RepositoryOverviewResponse(BaseModel):
    """High-level statistical overview of an analyzed repository."""

    project_id: str
    name: str
    source_type: Literal["github", "zip"]
    source_label: str
    import_timestamp: datetime
    status: str
    total_files_scanned: int = Field(ge=0)
    analyzed_file_count: int = Field(ge=0)
    ignored_file_count: int = Field(ge=0)
    js_file_count: int = Field(default=0, ge=0)
    jsx_file_count: int = Field(default=0, ge=0)
    ts_file_count: int = Field(default=0, ge=0)
    tsx_file_count: int = Field(default=0, ge=0)
    total_size_bytes: int = Field(default=0, ge=0)
    supported_source_size_bytes: int = Field(default=0, ge=0)
    internal_dependency_edges: int = Field(ge=0)
    internal_import_statements: int = Field(ge=0)
    resolved_alias_count: int = Field(default=0, ge=0)
    external_import_count: int = Field(ge=0)
    unique_external_package_count: int = Field(ge=0)
    asset_dependency_count: int = Field(default=0, ge=0)
    unresolved_import_count: int = Field(ge=0)
    circular_dependency_count: int = Field(ge=0)
    files_in_cycles_count: int = Field(ge=0)
    parse_error_count: int = Field(ge=0)
    most_connected_files: list[ConnectedFileMetric]
    top_external_packages: list[ExternalPackageMetric]
    asset_dependencies: list[AssetDependencyRecord] = Field(default_factory=list)
    unresolved_imports: list[UnresolvedImportRecord]
    logs: list[AnalysisLogEntry] = Field(default_factory=list)


class CycleFileRef(BaseModel):
    """File participating in a detected dependency cycle."""

    file_id: str
    name: str
    path: str


class DependencyCycleItem(BaseModel):
    """Single detected directed cycle in the internal dependency graph."""

    cycle_id: str
    length: int = Field(ge=1)
    files: list[CycleFileRef]
    cycle_path: list[str]


class RepositoryCyclesResponse(BaseModel):
    """Circular dependency report."""

    project_id: str
    name: str
    circular_dependency_count: int = Field(ge=0)
    files_in_cycles_count: int = Field(ge=0)
    cycles: list[DependencyCycleItem]
    truncated: bool = False


class ImpactChain(BaseModel):
    """Ordered dependency path from an affected file to the target file."""

    file_ids: list[str]
    paths: list[str]


class ImpactedFileItem(BaseModel):
    """Potentially affected file from change impact analysis."""

    file_id: str
    name: str
    path: str
    impact_level: Literal["direct", "indirect"]
    distance: int = Field(ge=1)
    dependency_types: list[str] = Field(default_factory=list)
    chains: list[ImpactChain]


class ImpactAnalysisResponse(BaseModel):
    """Deterministic change impact analysis ('What Breaks If...?') result."""

    project_id: str
    target_file_id: str
    target_name: str
    target_path: str
    action: Literal["modify", "remove", "rename"]
    action_summary: str
    disclaimer: str
    total_potentially_affected: int = Field(ge=0)
    direct_impact_count: int = Field(ge=0)
    indirect_impact_count: int = Field(ge=0)
    direct_affected: list[ImpactedFileItem]
    indirect_affected: list[ImpactedFileItem]
    affected_file_ids: list[str]
