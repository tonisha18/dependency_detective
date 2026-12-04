"""Deterministic file filtering, indexing, and hierarchical repository tree builder."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from pathlib import Path

from app.core.config import settings
from app.models.schemas import FileEntry, FileTreeNode


def make_file_id(rel_posix_path: str) -> str:
    """Return a deterministic URL-safe file identifier from a POSIX relative path."""
    return hashlib.sha256(rel_posix_path.encode("utf-8")).hexdigest()[:12]


@dataclass
class ScannedFileRecord:
    """Internal representation of an indexed source file on disk."""

    file_id: str
    name: str
    rel_path: str
    extension: str
    abs_path: Path
    size_bytes: int
    line_count: int


@dataclass
class ScanResult:
    """Result of scanning and classifying a repository directory."""

    analyzed_records: dict[str, ScannedFileRecord] = field(default_factory=dict)
    path_to_file_id: dict[str, str] = field(default_factory=dict)
    analyzed_files: list[FileEntry] = field(default_factory=list)
    ignored_files: list[FileEntry] = field(default_factory=list)
    tree: list[FileTreeNode] = field(default_factory=list)
    ignored_directories_seen: list[str] = field(default_factory=list)
    extension_counts: dict[str, int] = field(
        default_factory=lambda: {".js": 0, ".jsx": 0, ".ts": 0, ".tsx": 0}
    )
    total_size_bytes: int = 0
    supported_source_size_bytes: int = 0

    @property
    def total_files_scanned(self) -> int:
        return len(self.analyzed_files) + len(self.ignored_files)


def _read_utf8_and_line_count(path: Path) -> int | None:
    """Verify a source file can be decoded as UTF-8 without null bytes and count lines."""
    try:
        raw = path.read_bytes()
    except OSError:
        return None
    if b"\x00" in raw:
        return None
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return None
    if not text:
        return 0
    return len(text.splitlines())


def scan_repository_files(root_dir: Path) -> ScanResult:
    """Walk root_dir deterministically, separating indexed JS/TS files from ignored paths."""
    result = ScanResult()
    supported_exts = set(settings.supported_extensions)
    ignored_dirs = settings.ignored_directories

    def walk_dir(current_dir: Path, rel_dir: str) -> list[FileTreeNode]:
        nodes: list[FileTreeNode] = []
        try:
            entries = sorted(
                current_dir.iterdir(),
                key=lambda p: (not p.is_dir(), p.name.lower(), p.name),
            )
        except OSError:
            return nodes

        for entry in entries:
            if entry.is_symlink():
                continue

            entry_rel = f"{rel_dir}/{entry.name}" if rel_dir else entry.name

            if entry.is_dir():
                if entry.name in ignored_dirs:
                    result.ignored_directories_seen.append(entry_rel)
                    nodes.append(
                        FileTreeNode(
                            id=f"dir:{entry_rel}",
                            name=entry.name,
                            path=entry_rel,
                            kind="directory",
                            status="ignored",
                            ignore_reason="ignored_directory",
                            children=[],
                        )
                    )
                    continue

                children = walk_dir(entry, entry_rel)
                dir_status = (
                    "analyzed"
                    if any(child.status == "analyzed" for child in children)
                    else "ignored"
                )
                nodes.append(
                    FileTreeNode(
                        id=f"dir:{entry_rel}",
                        name=entry.name,
                        path=entry_rel,
                        kind="directory",
                        status=dir_status,
                        ignore_reason=None if dir_status == "analyzed" else "no_supported_files",
                        children=children,
                    )
                )
                continue

            if not entry.is_file():
                continue

            ext = entry.suffix.lower()
            try:
                size_bytes = entry.stat().st_size
            except OSError:
                size_bytes = 0

            result.total_size_bytes += size_bytes

            file_id = make_file_id(entry_rel)
            while (
                file_id in result.analyzed_records
                and result.analyzed_records[file_id].rel_path != entry_rel
            ):
                file_id = hashlib.sha256(f"{entry_rel}:{file_id}".encode("utf-8")).hexdigest()[:12]

            ignore_reason: str | None = None
            line_count = 0

            if entry.name.lower().endswith((".min.js", ".bundle.js")):
                ignore_reason = "generated_bundle"
            elif ext not in supported_exts:
                ignore_reason = "unsupported_extension"
            elif size_bytes > settings.max_single_file_bytes:
                ignore_reason = "exceeds_file_size_limit"
            else:
                counted = _read_utf8_and_line_count(entry)
                if counted is None:
                    ignore_reason = "unreadable_or_binary"
                else:
                    line_count = counted

            if ignore_reason is None:
                result.supported_source_size_bytes += size_bytes
                if ext in result.extension_counts:
                    result.extension_counts[ext] += 1

                file_entry = FileEntry(
                    file_id=file_id,
                    name=entry.name,
                    path=entry_rel,
                    extension=ext,
                    size_bytes=size_bytes,
                    line_count=line_count,
                    status="analyzed",
                )
                record = ScannedFileRecord(
                    file_id=file_id,
                    name=entry.name,
                    rel_path=entry_rel,
                    extension=ext,
                    abs_path=entry,
                    size_bytes=size_bytes,
                    line_count=line_count,
                )
                result.analyzed_records[file_id] = record
                result.path_to_file_id[entry_rel] = file_id
                result.analyzed_files.append(file_entry)
                nodes.append(
                    FileTreeNode(
                        id=f"file:{file_id}",
                        name=entry.name,
                        path=entry_rel,
                        kind="file",
                        status="analyzed",
                        extension=ext,
                        size_bytes=size_bytes,
                        line_count=line_count,
                        file_id=file_id,
                    )
                )
            else:
                ignored_entry = FileEntry(
                    file_id=file_id,
                    name=entry.name,
                    path=entry_rel,
                    extension=ext or "(none)",
                    size_bytes=size_bytes,
                    line_count=0,
                    status="ignored",
                    ignore_reason=ignore_reason,
                )
                result.ignored_files.append(ignored_entry)
                nodes.append(
                    FileTreeNode(
                        id=f"ignored:{file_id}",
                        name=entry.name,
                        path=entry_rel,
                        kind="file",
                        status="ignored",
                        ignore_reason=ignore_reason,
                        extension=ext or None,
                        size_bytes=size_bytes,
                        line_count=0,
                        file_id=file_id,
                    )
                )

        return nodes

    result.tree = walk_dir(root_dir, "")
    return result
