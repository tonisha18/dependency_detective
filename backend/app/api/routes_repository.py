"""Repository import, dependency graph, statistics, cycle, and impact REST endpoints."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, HTTPException, Query, UploadFile

from app.core.config import settings
from app.models.schemas import (
    AnalysisLogEntry,
    FileDetailResponse,
    GitHubImportRequest,
    ImpactAnalysisResponse,
    RepositoryCyclesResponse,
    RepositoryFilesResponse,
    RepositoryGraphResponse,
    RepositoryImportResponse,
    RepositoryOverviewResponse,
    RepositoryTreeResponse,
)
from app.services.file_filter import ScanResult, scan_repository_files
from app.services.graph_builder import (
    ProjectAnalysis,
    build_dependency_graph,
    build_file_detail,
    build_graph_payload,
    get_most_connected_files,
)
from app.services.impact_analyzer import analyze_change_impact
from app.services.ingestion import (
    IngestionError,
    download_github_zip,
    safe_extract_zip,
)
from app.services.parser import ParserRuntimeError, parse_source_files
from app.services.resolver import resolve_all_dependencies
from app.services.session_store import ProjectSession, session_store

router = APIRouter(prefix="/repository", tags=["repository"])


def _log(level: Literal["info", "warn", "error"], message: str) -> AnalysisLogEntry:
    return AnalysisLogEntry(
        timestamp=datetime.now(timezone.utc),
        level=level,
        message=message,
    )


def _get_session_or_404(project_id: str) -> ProjectSession:
    session = session_store.get_session(project_id)
    if session is None:
        raise HTTPException(
            status_code=404,
            detail=f"Repository session '{project_id}' was not found or has expired.",
        )
    return session


def _get_analysis_or_500(session: ProjectSession) -> ProjectAnalysis:
    analysis: ProjectAnalysis | None = session.analysis_data.get("analysis")
    if analysis is None:
        raise HTTPException(status_code=500, detail="Repository analysis state is unavailable.")
    return analysis


def _finalize_ingestion_and_analyze(
    session: ProjectSession,
    extracted_count: int,
    skipped_ignored: int,
) -> RepositoryImportResponse:
    logs: list[AnalysisLogEntry] = [
        _log(
            "info",
            f"Extracted {extracted_count} file(s) ({skipped_ignored} ignored directory entries skipped).",
        )
    ]

    scan: ScanResult = scan_repository_files(session.workspace_dir)
    if scan.ignored_directories_seen:
        sample = ", ".join(scan.ignored_directories_seen[:8])
        suffix = "..." if len(scan.ignored_directories_seen) > 8 else ""
        logs.append(_log("info", f"Ignored directories excluded: {sample}{suffix}"))

    logs.append(
        _log(
            "info",
            f"Scanned {scan.total_files_scanned} file(s): {len(scan.analyzed_files)} analyzable JS/TS, {len(scan.ignored_files)} ignored.",
        )
    )

    if len(scan.analyzed_files) == 0:
        logs.append(
            _log(
                "warn",
                "No supported JavaScript (.js, .jsx) or TypeScript (.ts, .tsx) files found.",
            )
        )

    records = list(scan.analyzed_records.values())
    parsed_files = parse_source_files(records)
    for parsed in parsed_files.values():
        if parsed.parse_error:
            logs.append(_log("warn", f"Parse error in {parsed.rel_path}: {parsed.parse_error}"))

    resolved_deps = resolve_all_dependencies(
        parsed_files=parsed_files,
        scan=scan,
        root_dir=session.workspace_dir,
    )
    analysis = build_dependency_graph(
        scan=scan,
        parsed_files=parsed_files,
        resolved_deps=resolved_deps,
    )

    for unres in analysis.unresolved_imports[:15]:
        logs.append(
            _log(
                "warn",
                f"Unresolved import in {unres.source_path}:{unres.line} -> '{unres.module_specifier}'",
            )
        )
    if len(analysis.unresolved_imports) > 15:
        logs.append(
            _log(
                "warn",
                f"...and {len(analysis.unresolved_imports) - 15} additional unresolved import(s).",
            )
        )

    if analysis.cycles:
        logs.append(
            _log(
                "warn",
                f"Detected {len(analysis.cycles)} circular dependency cycle(s) involving {len(analysis.cycle_file_ids)} file(s).",
            )
        )

    logs.append(
        _log(
            "info",
            f"Graph built: {analysis.graph.number_of_nodes()} node(s), "
            f"{analysis.graph.number_of_edges()} internal edge(s) "
            f"({analysis.resolved_alias_count} alias import(s) resolved), "
            f"{analysis.external_import_count} external import(s), "
            f"{len(analysis.asset_dependencies)} asset import(s).",
        )
    )

    session.status = "analyzed"
    session.analysis_data = {"scan": scan, "analysis": analysis}
    session.logs = [entry.model_dump(mode="json") for entry in logs]

    return RepositoryImportResponse(
        project_id=session.project_id,
        name=session.name,
        source_type=session.source_type,  # type: ignore[arg-type]
        source_label=session.source_label,
        import_timestamp=session.created_at,
        status=session.status,
        total_files_scanned=scan.total_files_scanned,
        analyzed_file_count=len(scan.analyzed_files),
        ignored_file_count=len(scan.ignored_files),
        js_file_count=scan.extension_counts.get(".js", 0),
        jsx_file_count=scan.extension_counts.get(".jsx", 0),
        ts_file_count=scan.extension_counts.get(".ts", 0),
        tsx_file_count=scan.extension_counts.get(".tsx", 0),
        total_size_bytes=scan.total_size_bytes,
        supported_source_size_bytes=scan.supported_source_size_bytes,
        internal_dependency_count=analysis.graph.number_of_edges(),
        resolved_alias_count=analysis.resolved_alias_count,
        external_import_count=analysis.external_import_count,
        asset_dependency_count=len(analysis.asset_dependencies),
        unresolved_import_count=len(analysis.unresolved_imports),
        circular_dependency_count=len(analysis.cycles),
        logs=logs,
    )


@router.post("/upload", response_model=RepositoryImportResponse)
async def upload_repository_zip(file: UploadFile = File(...)) -> RepositoryImportResponse:
    """Upload a ZIP archive, extract it safely, and run static dependency analysis."""
    filename = file.filename or "repository.zip"
    if not filename.lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Uploaded file must have a .zip extension.")

    raw_bytes = await file.read()
    if len(raw_bytes) > settings.max_upload_size_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Uploaded file exceeds maximum allowed size of {settings.max_upload_size_bytes // (1024 * 1024)} MB.",
        )

    project_name = Path(filename).stem or "uploaded-repository"
    session = session_store.create_session(
        name=project_name,
        source_type="zip",
        source_label=filename,
    )
    try:
        summary = safe_extract_zip(raw_bytes, session.workspace_dir)
        return _finalize_ingestion_and_analyze(
            session=session,
            extracted_count=summary.extracted_file_count,
            skipped_ignored=summary.skipped_ignored_entries,
        )
    except IngestionError as exc:
        session_store.delete_session(session.project_id)
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    except ParserRuntimeError as exc:
        session_store.delete_session(session.project_id)
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        session_store.delete_session(session.project_id)
        raise HTTPException(status_code=500, detail=f"Unexpected analysis error: {exc}") from exc


@router.post("/github", response_model=RepositoryImportResponse)
async def import_github_repository(payload: GitHubImportRequest) -> RepositoryImportResponse:
    """Validate a public GitHub URL, download its archive, extract safely, and analyze."""
    try:
        spec, zip_bytes = await download_github_zip(payload.url)
    except IngestionError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    session = session_store.create_session(
        name=spec.display_name,
        source_type="github",
        source_label=payload.url.strip(),
    )
    try:
        summary = safe_extract_zip(
            zip_bytes, session.workspace_dir, force_strip_root=True
        )
        return _finalize_ingestion_and_analyze(
            session=session,
            extracted_count=summary.extracted_file_count,
            skipped_ignored=summary.skipped_ignored_entries,
        )
    except IngestionError as exc:
        session_store.delete_session(session.project_id)
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    except ParserRuntimeError as exc:
        session_store.delete_session(session.project_id)
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        session_store.delete_session(session.project_id)
        raise HTTPException(status_code=500, detail=f"Unexpected analysis error: {exc}") from exc


@router.get("/{project_id}/overview", response_model=RepositoryOverviewResponse)
async def get_repository_overview(project_id: str) -> RepositoryOverviewResponse:
    """Return high-level dependency statistics, top connected files, and warnings."""
    session = _get_session_or_404(project_id)
    analysis = _get_analysis_or_500(session)
    scan = analysis.scan
    logs = [AnalysisLogEntry.model_validate(item) for item in session.logs]

    return RepositoryOverviewResponse(
        project_id=session.project_id,
        name=session.name,
        source_type=session.source_type,  # type: ignore[arg-type]
        source_label=session.source_label,
        import_timestamp=session.created_at,
        status=session.status,
        total_files_scanned=scan.total_files_scanned,
        analyzed_file_count=len(scan.analyzed_files),
        ignored_file_count=len(scan.ignored_files),
        js_file_count=scan.extension_counts.get(".js", 0),
        jsx_file_count=scan.extension_counts.get(".jsx", 0),
        ts_file_count=scan.extension_counts.get(".ts", 0),
        tsx_file_count=scan.extension_counts.get(".tsx", 0),
        total_size_bytes=scan.total_size_bytes,
        supported_source_size_bytes=scan.supported_source_size_bytes,
        internal_dependency_edges=analysis.graph.number_of_edges(),
        internal_import_statements=analysis.internal_import_statements,
        resolved_alias_count=analysis.resolved_alias_count,
        external_import_count=analysis.external_import_count,
        unique_external_package_count=len(analysis.external_package_metrics),
        asset_dependency_count=len(analysis.asset_dependencies),
        unresolved_import_count=len(analysis.unresolved_imports),
        circular_dependency_count=len(analysis.cycles),
        files_in_cycles_count=len(analysis.cycle_file_ids),
        parse_error_count=analysis.parse_error_count,
        most_connected_files=get_most_connected_files(analysis, limit=12),
        top_external_packages=analysis.external_package_metrics[:15],
        asset_dependencies=analysis.asset_dependencies,
        unresolved_imports=analysis.unresolved_imports,
        logs=logs,
    )


@router.get("/{project_id}/tree", response_model=RepositoryTreeResponse)
async def get_repository_tree(project_id: str) -> RepositoryTreeResponse:
    """Return only the hierarchical folder and file tree for the repository."""
    session = _get_session_or_404(project_id)
    analysis = _get_analysis_or_500(session)
    scan = analysis.scan

    return RepositoryTreeResponse(
        project_id=session.project_id,
        name=session.name,
        total_files_scanned=scan.total_files_scanned,
        analyzed_file_count=len(scan.analyzed_files),
        ignored_file_count=len(scan.ignored_files),
        tree=scan.tree,
    )


@router.get("/{project_id}/files", response_model=RepositoryFilesResponse)
async def get_repository_files(project_id: str) -> RepositoryFilesResponse:
    """Return the hierarchical repository tree and analyzed vs. ignored file lists."""
    session = _get_session_or_404(project_id)
    analysis = _get_analysis_or_500(session)
    scan = analysis.scan

    return RepositoryFilesResponse(
        project_id=session.project_id,
        name=session.name,
        total_files_scanned=scan.total_files_scanned,
        analyzed_file_count=len(scan.analyzed_files),
        ignored_file_count=len(scan.ignored_files),
        tree=scan.tree,
        analyzed_files=scan.analyzed_files,
        ignored_files=scan.ignored_files,
    )


@router.get("/{project_id}/graph", response_model=RepositoryGraphResponse)
async def get_repository_graph(project_id: str) -> RepositoryGraphResponse:
    """Return all nodes and directed edges for the internal dependency graph."""
    session = _get_session_or_404(project_id)
    analysis = _get_analysis_or_500(session)
    nodes, edges = build_graph_payload(analysis)

    return RepositoryGraphResponse(
        project_id=session.project_id,
        name=session.name,
        node_count=len(nodes),
        edge_count=len(edges),
        nodes=nodes,
        edges=edges,
    )


@router.get("/{project_id}/file/{file_id}", response_model=FileDetailResponse)
async def get_file_detail(project_id: str, file_id: str) -> FileDetailResponse:
    """Return direct, reverse, and transitive dependencies, imports, and exports for a file."""
    session = _get_session_or_404(project_id)
    analysis = _get_analysis_or_500(session)
    detail = build_file_detail(project_id=project_id, analysis=analysis, file_id=file_id)
    if detail is None:
        raise HTTPException(status_code=404, detail=f"File '{file_id}' not found in repository.")
    return detail


@router.get("/{project_id}/impact/{file_id}", response_model=ImpactAnalysisResponse)
async def get_change_impact(
    project_id: str,
    file_id: str,
    action: Literal["modify", "remove", "rename"] = Query(default="modify"),
) -> ImpactAnalysisResponse:
    """Perform deterministic 'What Breaks If...?' reverse-dependency impact analysis."""
    session = _get_session_or_404(project_id)
    analysis = _get_analysis_or_500(session)
    result = analyze_change_impact(
        project_id=project_id,
        analysis=analysis,
        file_id=file_id,
        action=action,
    )
    if result is None:
        raise HTTPException(status_code=404, detail=f"File '{file_id}' not found in repository.")
    return result


@router.get("/{project_id}/cycles", response_model=RepositoryCyclesResponse)
async def get_repository_cycles(project_id: str) -> RepositoryCyclesResponse:
    """Return detected circular dependency cycles and participating files."""
    session = _get_session_or_404(project_id)
    analysis = _get_analysis_or_500(session)

    return RepositoryCyclesResponse(
        project_id=session.project_id,
        name=session.name,
        circular_dependency_count=len(analysis.cycles),
        files_in_cycles_count=len(analysis.cycle_file_ids),
        cycles=analysis.cycles,
        truncated=analysis.cycles_truncated,
    )


@router.delete("/{project_id}")
async def delete_repository_session(project_id: str) -> dict[str, str]:
    """Delete an active repository session and remove its temporary workspace."""
    deleted = session_store.delete_session(project_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Repository session not found.")
    return {"status": "deleted", "project_id": project_id}
