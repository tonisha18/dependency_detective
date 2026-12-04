"""Safe repository ingestion for ZIP archives and public GitHub URLs."""

from __future__ import annotations

import io
import posixpath
import re
import stat
import zipfile
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse

import httpx

from app.core.config import settings

GITHUB_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
WINDOWS_DRIVE_RE = re.compile(r"^[A-Za-z]:")


class IngestionError(Exception):
    """Domain error raised when repository validation, download, or extraction fails."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


@dataclass
class GitHubRepoSpec:
    """Validated public GitHub repository coordinates."""

    owner: str
    repo: str
    branch: str | None = None

    @property
    def display_name(self) -> str:
        return f"{self.owner}/{self.repo}"

    @property
    def archive_url(self) -> str:
        if self.branch:
            return f"https://github.com/{self.owner}/{self.repo}/archive/refs/heads/{self.branch}.zip"
        return f"https://github.com/{self.owner}/{self.repo}/archive/HEAD.zip"


@dataclass
class ExtractionSummary:
    """Summary of files extracted or skipped during safe ZIP ingestion."""

    extracted_file_count: int = 0
    total_uncompressed_bytes: int = 0
    skipped_ignored_entries: int = 0
    ignored_directories_created: list[str] = field(default_factory=list)


def parse_github_url(raw_url: str) -> GitHubRepoSpec:
    """Validate and parse a public GitHub repository URL."""
    cleaned = raw_url.strip()
    if not cleaned:
        raise IngestionError("GitHub repository URL must not be empty.", status_code=400)

    parsed = urlparse(cleaned)
    if parsed.scheme != "https":
        raise IngestionError(
            "Only HTTPS GitHub URLs are supported (e.g. https://github.com/owner/repo).",
            status_code=400,
        )
    if parsed.netloc.lower() != "github.com":
        raise IngestionError(
            "URL host must be github.com (public GitHub repositories only).",
            status_code=400,
        )
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise IngestionError(
            "GitHub URL must not contain credentials, query parameters, or fragments.",
            status_code=400,
        )

    parts = [part for part in parsed.path.split("/") if part]
    if len(parts) < 2:
        raise IngestionError(
            "GitHub URL must include owner and repository name (https://github.com/owner/repo).",
            status_code=400,
        )

    owner = parts[0]
    repo = parts[1]
    if repo.endswith(".git"):
        repo = repo[:-4]

    if (
        not owner
        or not repo
        or owner in {".", ".."}
        or repo in {".", ".."}
        or not GITHUB_SEGMENT_RE.match(owner)
        or not GITHUB_SEGMENT_RE.match(repo)
    ):
        raise IngestionError(
            "GitHub owner or repository name contains invalid characters.",
            status_code=400,
        )

    branch: str | None = None
    if len(parts) > 2:
        if len(parts) >= 4 and parts[2] == "tree":
            branch_candidate = "/".join(parts[3:])
            if ".." in branch_candidate or not branch_candidate:
                raise IngestionError("Invalid branch path in GitHub URL.", status_code=400)
            branch = branch_candidate
        else:
            raise IngestionError(
                "Unsupported GitHub URL path. Use https://github.com/owner/repo or .../tree/branch.",
                status_code=400,
            )

    return GitHubRepoSpec(owner=owner, repo=repo, branch=branch)


def _validate_archive_member_path(raw_name: str) -> PurePosixPath:
    """Validate a ZIP member path and reject any path traversal or unsafe path constructs."""
    if "\x00" in raw_name:
        raise IngestionError("ZIP archive contains null byte in entry path.", status_code=400)

    normalized_slashes = raw_name.replace("\\", "/")
    if normalized_slashes.startswith("/") or WINDOWS_DRIVE_RE.match(normalized_slashes):
        raise IngestionError(
            f"Unsafe absolute path detected in ZIP archive: {raw_name}",
            status_code=400,
        )

    parts = [p for p in normalized_slashes.split("/") if p not in ("", ".")]
    if any(part == ".." for part in parts):
        raise IngestionError(
            f"Path traversal detected in ZIP archive entry: {raw_name}",
            status_code=400,
        )

    rejoined = posixpath.normpath("/".join(parts)) if parts else ""
    if rejoined == ".." or rejoined.startswith("../"):
        raise IngestionError(
            f"Path traversal detected in ZIP archive entry: {raw_name}",
            status_code=400,
        )

    return PurePosixPath(*parts) if parts else PurePosixPath()


NON_WRAPPER_ROOT_NAMES = frozenset(
    {
        "src",
        "lib",
        "app",
        "source",
        "packages",
        "components",
        "pages",
        "utils",
        "hooks",
        "services",
        "api",
        "tests",
        "test",
    }
)


def _detect_common_root_prefix(
    paths: list[PurePosixPath], force_strip: bool = False
) -> str | None:
    """Detect if all non-empty archive entries share a single top-level wrapper directory."""
    first_parts = {p.parts[0] for p in paths if len(p.parts) > 0}
    if len(first_parts) != 1:
        return None
    root_name = next(iter(first_parts))
    if not force_strip and root_name.lower() in NON_WRAPPER_ROOT_NAMES:
        return None
    # Only strip if at least one entry resides inside that root directory
    if any(len(p.parts) >= 2 for p in paths):
        return root_name
    return None


def safe_extract_zip(
    zip_bytes: bytes, dest_dir: Path, force_strip_root: bool = False
) -> ExtractionSummary:
    """Safely extract a ZIP archive into dest_dir with strict security and resource limits."""
    if not zip_bytes:
        raise IngestionError("Uploaded ZIP file is empty.", status_code=400)
    if len(zip_bytes) > settings.max_upload_size_bytes:
        raise IngestionError(
            f"Archive exceeds maximum allowed size of {settings.max_upload_size_bytes // (1024 * 1024)} MB.",
            status_code=413,
        )

    try:
        archive = zipfile.ZipFile(io.BytesIO(zip_bytes))
    except zipfile.BadZipFile as exc:
        raise IngestionError("Invalid or corrupted ZIP archive.", status_code=400) from exc

    summary = ExtractionSummary()
    dest_resolved = dest_dir.resolve()
    ignored_dirs = settings.ignored_directories

    with archive:
        infos = archive.infolist()
        if not infos:
            raise IngestionError("ZIP archive contains no entries.", status_code=400)

        validated_entries: list[tuple[zipfile.ZipInfo, PurePosixPath]] = []
        total_uncompressed = 0
        file_entry_count = 0

        for info in infos:
            # Reject symlinks inside ZIP archives
            unix_mode = info.external_attr >> 16
            if stat.S_ISLNK(unix_mode):
                raise IngestionError(
                    f"Symbolic links are not permitted in ZIP archives: {info.filename}",
                    status_code=400,
                )

            rel_posix = _validate_archive_member_path(info.filename)
            if not rel_posix.parts:
                continue

            if not info.is_dir():
                file_entry_count += 1
                total_uncompressed += max(0, info.file_size)

                if file_entry_count > settings.max_file_count:
                    raise IngestionError(
                        f"Archive exceeds maximum limit of {settings.max_file_count} files.",
                        status_code=413,
                    )
                if total_uncompressed > settings.max_extracted_size_bytes:
                    raise IngestionError(
                        f"Extracted contents exceed maximum limit of {settings.max_extracted_size_bytes // (1024 * 1024)} MB.",
                        status_code=413,
                    )

            validated_entries.append((info, rel_posix))

        all_paths = [p for _, p in validated_entries]
        common_root = _detect_common_root_prefix(all_paths, force_strip=force_strip_root)

        for info, rel_posix in validated_entries:
            effective_parts = (
                rel_posix.parts[1:]
                if common_root and rel_posix.parts[0] == common_root
                else rel_posix.parts
            )
            if not effective_parts:
                continue

            # If entry is inside an ignored directory (e.g., node_modules, .git),
            # create only the top-level ignored directory marker so Explorer shows it
            # without writing thousands of ignored files to disk.
            ignored_idx = next(
                (idx for idx, part in enumerate(effective_parts) if part in ignored_dirs),
                None,
            )
            if ignored_idx is not None:
                marker_rel = Path(*effective_parts[: ignored_idx + 1])
                marker_target = (dest_resolved / marker_rel).resolve()
                if not marker_target.is_relative_to(dest_resolved):
                    raise IngestionError("Resolved path escapes workspace root.", status_code=400)
                if not marker_target.exists():
                    marker_target.mkdir(parents=True, exist_ok=True)
                    summary.ignored_directories_created.append(
                        "/".join(effective_parts[: ignored_idx + 1])
                    )
                summary.skipped_ignored_entries += 1
                continue

            target_path = (dest_resolved / Path(*effective_parts)).resolve()
            if not target_path.is_relative_to(dest_resolved):
                raise IngestionError(
                    f"Resolved path escapes workspace root: {info.filename}",
                    status_code=400,
                )

            if info.is_dir():
                target_path.mkdir(parents=True, exist_ok=True)
                continue

            target_path.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info, "r") as src, target_path.open("wb") as dst:
                bytes_written = 0
                while True:
                    chunk = src.read(65536)
                    if not chunk:
                        break
                    bytes_written += len(chunk)
                    summary.total_uncompressed_bytes += len(chunk)
                    if summary.total_uncompressed_bytes > settings.max_extracted_size_bytes:
                        raise IngestionError(
                            "Archive uncompressed size exceeded safety limit during extraction.",
                            status_code=413,
                        )
                    dst.write(chunk)

            summary.extracted_file_count += 1

    return summary


async def download_github_zip(raw_url: str) -> tuple[GitHubRepoSpec, bytes]:
    """Validate and download a public GitHub repository archive as ZIP bytes."""
    spec = parse_github_url(raw_url)
    headers = {
        "User-Agent": "Dependency-Detective/0.1.0",
        "Accept": "application/zip, application/octet-stream",
    }

    try:
        async with httpx.AsyncClient(
            timeout=settings.github_download_timeout_seconds,
            follow_redirects=True,
        ) as client:
            async with client.stream("GET", spec.archive_url, headers=headers) as response:
                if response.status_code in (401, 404):
                    raise IngestionError(
                        f"GitHub repository '{spec.display_name}' was not found or is private. "
                        "Dependency Detective supports public repositories only.",
                        status_code=404,
                    )
                if response.status_code in (403, 429):
                    raise IngestionError(
                        "GitHub access was denied or rate-limited for this request. Try again later or upload a ZIP archive.",
                        status_code=502,
                    )
                if response.status_code >= 400:
                    raise IngestionError(
                        f"GitHub returned HTTP {response.status_code} while fetching archive.",
                        status_code=502,
                    )

                content_length = response.headers.get("Content-Length")
                if content_length and content_length.isdigit():
                    if int(content_length) > settings.max_upload_size_bytes:
                        raise IngestionError(
                            f"GitHub archive exceeds maximum allowed size of {settings.max_upload_size_bytes // (1024 * 1024)} MB.",
                            status_code=413,
                        )

                buffer = io.BytesIO()
                total_read = 0
                async for chunk in response.aiter_bytes(chunk_size=65536):
                    total_read += len(chunk)
                    if total_read > settings.max_upload_size_bytes:
                        raise IngestionError(
                            f"GitHub archive exceeds maximum allowed download size of {settings.max_upload_size_bytes // (1024 * 1024)} MB.",
                            status_code=413,
                        )
                    buffer.write(chunk)

                return spec, buffer.getvalue()
    except httpx.TimeoutException as exc:
        raise IngestionError(
            "Timed out while downloading repository archive from GitHub.",
            status_code=504,
        ) from exc
    except httpx.RequestError as exc:
        raise IngestionError(
            f"Network error while contacting GitHub: {exc}",
            status_code=502,
        ) from exc
