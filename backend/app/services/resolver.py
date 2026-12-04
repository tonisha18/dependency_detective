"""Deterministic JavaScript/TypeScript module, alias, and asset import resolver."""

from __future__ import annotations

import json
import os
import posixpath
import re
import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

from app.core.config import settings
from app.services.file_filter import ScanResult
from app.services.parser import ParsedFileResult

ALIAS_PARSER_SCRIPT_PATH = (
    Path(__file__).resolve().parent.parent / "parsers" / "extract_aliases.mjs"
)

EXTENSION_PROBE_ORDER = (".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs")
TS_ESM_JS_EQUIVALENTS: dict[str, tuple[str, ...]] = {
    ".js": (".ts", ".tsx", ".js"),
    ".jsx": (".tsx", ".jsx"),
    ".mjs": (".mts", ".mjs"),
    ".cjs": (".cts", ".cjs"),
}

ASSET_EXTENSIONS = frozenset(
    {
        ".css",
        ".scss",
        ".sass",
        ".less",
        ".styl",
        ".svg",
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".webp",
        ".avif",
        ".ico",
        ".bmp",
        ".woff",
        ".woff2",
        ".ttf",
        ".otf",
        ".eot",
        ".json",
        ".mp3",
        ".wav",
        ".ogg",
        ".mp4",
        ".webm",
        ".glsl",
        ".vert",
        ".frag",
    }
)

TS_JS_CONFIG_NAMES = ("tsconfig.json", "jsconfig.json")
BUNDLER_CONFIG_NAMES = (
    "vite.config.ts",
    "vite.config.js",
    "vite.config.mts",
    "vite.config.mjs",
    "next.config.ts",
    "next.config.js",
    "next.config.mjs",
    "webpack.config.js",
    "webpack.config.cjs",
    "webpack.config.mjs",
)


@dataclass
class ResolvedDependency:
    """Resolved or classified import/re-export relationship."""

    source_file_id: str
    source_path: str
    module_specifier: str
    dependency_type: str
    specifiers: list[str]
    is_type_only: bool
    line: int
    category: str  # "internal" | "external" | "asset"
    resolution_status: str  # "resolved" | "unresolved" | "external" | "asset"
    resolution_method: str | None = None
    is_alias: bool = False
    target_file_id: str | None = None
    target_path: str | None = None
    package_name: str | None = None
    asset_type: str | None = None
    resolution_note: str | None = None


@dataclass
class ProjectAliasConfig:
    """Normalized alias & baseUrl configuration scoped to a directory inside the repository."""

    config_dir_rel: str  # "" for repo root, or e.g. "frontend"
    config_source: str  # e.g. "frontend/tsconfig.json"
    base_url_rel: str | None = None  # relative to repo root
    paths: dict[str, list[str]] = field(default_factory=dict)  # targets relative to repo root


def _strip_json_comments(text: str) -> str:
    """Strip /* */ and // comments and trailing commas from tsconfig/jsconfig safely."""
    pattern = re.compile(r'("(?:\\.|[^"\\])*")|//[^\n]*|/\*[\s\S]*?\*/')
    without_comments = pattern.sub(lambda m: m.group(1) if m.group(1) else "", text)
    return re.sub(r",(\s*[}\]])", r"\1", without_comments)


def _read_json_config(path: Path) -> dict | None:
    try:
        raw = path.read_text(encoding="utf-8")
        data = json.loads(_strip_json_comments(raw))
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


def _normalize_repo_join(base_dir_rel: str, target: str) -> str:
    """Join a relative target onto a repo-relative directory cleanly."""
    cleaned = target.replace("\\", "/").strip()
    if cleaned.startswith("/"):
        cleaned = cleaned.lstrip("/")
        return posixpath.normpath(cleaned) if cleaned else ""
    joined = posixpath.join(base_dir_rel, cleaned) if base_dir_rel else cleaned
    norm = posixpath.normpath(joined)
    return "" if norm == "." else norm


def _load_tsconfig_recursive(
    config_file: Path,
    root_dir: Path,
    visited: set[Path] | None = None,
) -> tuple[str | None, dict[str, list[str]]]:
    """Load compilerOptions.baseUrl and paths (relative to repo root), following extends."""
    visited = visited or set()
    resolved_file = config_file.resolve()
    if resolved_file in visited or not resolved_file.is_relative_to(root_dir.resolve()):
        return None, {}
    visited.add(resolved_file)

    data = _read_json_config(resolved_file)
    if not data:
        return None, {}

    inherited_base: str | None = None
    inherited_paths: dict[str, list[str]] = {}

    extends_val = data.get("extends")
    if isinstance(extends_val, str) and extends_val.startswith("."):
        parent_candidate = (resolved_file.parent / extends_val)
        if not parent_candidate.suffix:
            parent_candidate = parent_candidate.with_suffix(".json")
        if parent_candidate.is_file():
            inherited_base, inherited_paths = _load_tsconfig_recursive(
                parent_candidate, root_dir, visited
            )

    config_dir_rel = resolved_file.parent.relative_to(root_dir.resolve()).as_posix()
    if config_dir_rel == ".":
        config_dir_rel = ""

    compiler_opts = data.get("compilerOptions")
    base_url_rel = inherited_base
    paths: dict[str, list[str]] = dict(inherited_paths)

    if isinstance(compiler_opts, dict):
        raw_base = compiler_opts.get("baseUrl")
        if isinstance(raw_base, str):
            base_url_rel = _normalize_repo_join(config_dir_rel, raw_base)

        raw_paths = compiler_opts.get("paths")
        if isinstance(raw_paths, dict):
            # Per TypeScript spec, paths resolve relative to baseUrl if set, else config dir
            paths_anchor = base_url_rel if base_url_rel is not None else config_dir_rel
            for key, val in raw_paths.items():
                if isinstance(key, str) and isinstance(val, list):
                    normalized_targets: list[str] = []
                    for item in val:
                        if isinstance(item, str):
                            normalized_targets.append(
                                _normalize_repo_join(paths_anchor, item)
                            )
                    if normalized_targets:
                        paths[key] = normalized_targets

    # Also check referenced configs (e.g. Vite tsconfig.json -> tsconfig.app.json)
    references = data.get("references")
    if isinstance(references, list) and not paths:
        for ref in references:
            if isinstance(ref, dict) and isinstance(ref.get("path"), str):
                ref_path = (resolved_file.parent / ref["path"])
                if ref_path.is_dir():
                    ref_path = ref_path / "tsconfig.json"
                if ref_path.is_file():
                    ref_base, ref_paths = _load_tsconfig_recursive(
                        ref_path, root_dir, visited
                    )
                    if base_url_rel is None and ref_base is not None:
                        base_url_rel = ref_base
                    for k, v in ref_paths.items():
                        paths.setdefault(k, v)

    return base_url_rel, paths


def _extract_bundler_aliases(
    bundler_files: list[tuple[str, Path]], root_dir: Path
) -> list[ProjectAliasConfig]:
    """Safely extract static resolve.alias entries from Vite/Next/Webpack configs via AST."""
    if not bundler_files or not ALIAS_PARSER_SCRIPT_PATH.exists():
        return []
    node_exe = shutil.which("node")
    if not node_exe:
        return []

    payload = [
        {"relPath": rel_path, "absPath": str(abs_path)}
        for rel_path, abs_path in bundler_files
    ]
    try:
        completed = subprocess.run(
            [node_exe, str(ALIAS_PARSER_SCRIPT_PATH)],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=15,
            check=False,
        )
        if completed.returncode != 0:
            return []
        decoded = json.loads(completed.stdout)
    except (OSError, subprocess.SubprocessError, ValueError):
        return []

    configs: list[ProjectAliasConfig] = []
    for item in decoded.get("results", []):
        aliases = item.get("aliases") or {}
        if not isinstance(aliases, dict) or not aliases:
            continue
        rel_path = str(item.get("relPath", ""))
        config_dir_rel = posixpath.dirname(rel_path)
        paths: dict[str, list[str]] = {}
        for key, target in aliases.items():
            if not isinstance(key, str) or not isinstance(target, str):
                continue
            norm_target = _normalize_repo_join(config_dir_rel, target)
            # Normalize bundler prefix alias (e.g. "@" -> "@/*" and "@")
            clean_key = key.rstrip("/")
            if clean_key:
                paths[f"{clean_key}/*"] = [f"{norm_target.rstrip('/')}/*"]
                paths[clean_key] = [norm_target]
        if paths:
            configs.append(
                ProjectAliasConfig(
                    config_dir_rel=config_dir_rel,
                    config_source=rel_path,
                    base_url_rel=None,
                    paths=paths,
                )
            )
    return configs


def discover_project_configs(root_dir: Path) -> list[ProjectAliasConfig]:
    """Discover tsconfig.json, jsconfig.json, and bundler alias configs across the repository."""
    ignored_dirs = settings.ignored_directories
    configs: list[ProjectAliasConfig] = []
    bundler_files: list[tuple[str, Path]] = []

    for current_root, dir_names, file_names in os.walk(root_dir):
        dir_names[:] = sorted(d for d in dir_names if d not in ignored_dirs)
        current_path = Path(current_root)
        rel_dir = current_path.relative_to(root_dir).as_posix()
        if rel_dir == ".":
            rel_dir = ""

        for cfg_name in TS_JS_CONFIG_NAMES:
            if cfg_name in file_names:
                cfg_file = current_path / cfg_name
                base_url_rel, paths = _load_tsconfig_recursive(cfg_file, root_dir)
                if base_url_rel is not None or paths:
                    configs.append(
                        ProjectAliasConfig(
                            config_dir_rel=rel_dir,
                            config_source=f"{rel_dir}/{cfg_name}" if rel_dir else cfg_name,
                            base_url_rel=base_url_rel,
                            paths=paths,
                        )
                    )

        for b_name in BUNDLER_CONFIG_NAMES:
            if b_name in file_names:
                rel_cfg = f"{rel_dir}/{b_name}" if rel_dir else b_name
                bundler_files.append((rel_cfg, current_path / b_name))

    configs.extend(_extract_bundler_aliases(bundler_files, root_dir))
    return configs


def _configs_for_file(
    source_rel_path: str, all_configs: list[ProjectAliasConfig]
) -> list[ProjectAliasConfig]:
    """Return applicable configs for source_rel_path ordered from deepest ancestor to root."""
    applicable: list[ProjectAliasConfig] = []
    for cfg in all_configs:
        if cfg.config_dir_rel == "" or source_rel_path.startswith(f"{cfg.config_dir_rel}/"):
            applicable.append(cfg)
    applicable.sort(key=lambda c: (-len(c.config_dir_rel), c.config_source))
    return applicable


def _extract_package_name(specifier: str) -> str:
    """Extract npm package name (handling scoped @org/pkg and node: builtins)."""
    if specifier.startswith("node:"):
        return specifier
    parts = specifier.split("/")
    if specifier.startswith("@") and len(parts) >= 2:
        return f"{parts[0]}/{parts[1]}"
    return parts[0]


def _probe_source_candidate(
    candidate_rel: str,
    path_to_file_id: dict[str, str],
) -> tuple[str, str, str] | None:
    """Probe exact file, TS-ESM equivalents, extensions, and directory index files.

    Returns (target_file_id, target_path, resolution_method) or None.
    """
    normalized = posixpath.normpath(candidate_rel)
    if normalized == "." or normalized.startswith(".."):
        return None

    # 1. Exact path match
    if normalized in path_to_file_id:
        return path_to_file_id[normalized], normalized, "exact"

    # 2. TypeScript ESM mapping (import './foo.js' -> './foo.ts')
    posix_obj = PurePosixPath(normalized)
    suffix = posix_obj.suffix.lower()
    if suffix in TS_ESM_JS_EQUIVALENTS:
        stem_path = normalized[: -len(suffix)]
        for alt_ext in TS_ESM_JS_EQUIVALENTS[suffix]:
            alt_candidate = f"{stem_path}{alt_ext}"
            if alt_candidate in path_to_file_id:
                return path_to_file_id[alt_candidate], alt_candidate, "ts_esm"

    # 3. Extension probing (import './foo' -> './foo.ts', './foo.tsx', ...)
    for ext in EXTENSION_PROBE_ORDER:
        with_ext = f"{normalized}{ext}"
        if with_ext in path_to_file_id:
            return path_to_file_id[with_ext], with_ext, "extension"

    # 4. Directory index probing (import './dir' -> './dir/index.ts', ...)
    for ext in EXTENSION_PROBE_ORDER:
        index_candidate = f"{normalized}/index{ext}"
        if index_candidate in path_to_file_id:
            return path_to_file_id[index_candidate], index_candidate, "index"

    return None


def _probe_asset_candidate(candidate_rel: str, root_dir: Path) -> tuple[str, str] | None:
    """Check whether candidate_rel points to an existing non-code asset file on disk."""
    normalized = posixpath.normpath(candidate_rel)
    if normalized in {"", "."} or normalized.startswith(".."):
        return None

    root_resolved = root_dir.resolve()
    candidates = [normalized]
    if PurePosixPath(normalized).suffix == "":
        candidates.append(f"{normalized}.json")

    for cand in candidates:
        suffix = PurePosixPath(cand).suffix.lower()
        if suffix not in ASSET_EXTENSIONS:
            continue
        disk_path = (root_resolved / cand).resolve()
        try:
            if disk_path.is_relative_to(root_resolved) and disk_path.is_file():
                return cand, suffix.lstrip(".")
        except OSError:
            continue
    return None


def _resolve_candidate_or_asset(
    candidate_rel: str,
    scan: ScanResult,
    root_dir: Path,
) -> tuple[str | None, str | None, str | None, str | None]:
    """Attempt JS/TS source resolution first, then non-code asset resolution.

    Returns (target_file_id, target_path, source_method, asset_type).
    """
    matched = _probe_source_candidate(candidate_rel, scan.path_to_file_id)
    if matched:
        return matched[0], matched[1], matched[2], None

    asset = _probe_asset_candidate(candidate_rel, root_dir)
    if asset:
        return None, asset[0], None, asset[1]

    return None, None, None, None


def _resolve_tsconfig_alias(
    specifier: str,
    configs: list[ProjectAliasConfig],
    scan: ScanResult,
    root_dir: Path,
) -> tuple[str | None, str | None, str | None, str | None, bool, str | None]:
    """Try resolving specifier using applicable tsconfig/jsconfig/bundler configs.

    Returns (target_file_id, target_path, source_method, asset_type, matched_alias_pattern, config_source).
    """
    matched_pattern_any = False
    matched_config_source: str | None = None

    for cfg in configs:
        # Sort exact keys before wildcards, and longest prefix first for deterministic priority
        ordered_patterns = sorted(
            cfg.paths.items(),
            key=lambda kv: ("*" in kv[0], -len(kv[0]), kv[0]),
        )
        for pattern, targets in ordered_patterns:
            if "*" in pattern:
                prefix, suffix = pattern.split("*", 1)
                if specifier.startswith(prefix) and specifier.endswith(suffix):
                    matched_pattern_any = True
                    matched_config_source = cfg.config_source
                    end_idx = len(specifier) - len(suffix) if suffix else None
                    wildcard_val = specifier[len(prefix) : end_idx]
                    for target_pattern in targets:
                        replaced = target_pattern.replace("*", wildcard_val).replace("\\", "/")
                        fid, tpath, smethod, atype = _resolve_candidate_or_asset(
                            replaced, scan, root_dir
                        )
                        if fid or atype:
                            return fid, tpath, smethod, atype, True, cfg.config_source
            elif specifier == pattern:
                matched_pattern_any = True
                matched_config_source = cfg.config_source
                for target_pattern in targets:
                    fid, tpath, smethod, atype = _resolve_candidate_or_asset(
                        target_pattern, scan, root_dir
                    )
                    if fid or atype:
                        return fid, tpath, smethod, atype, True, cfg.config_source

        if cfg.base_url_rel is not None:
            candidate = (
                posixpath.join(cfg.base_url_rel, specifier)
                if cfg.base_url_rel
                else specifier
            )
            fid, tpath, smethod, atype = _resolve_candidate_or_asset(
                candidate, scan, root_dir
            )
            if fid or atype:
                return fid, tpath, smethod, atype, True, cfg.config_source

    return None, None, None, None, matched_pattern_any, matched_config_source


def resolve_all_dependencies(
    parsed_files: dict[str, ParsedFileResult],
    scan: ScanResult,
    root_dir: Path,
) -> list[ResolvedDependency]:
    """Resolve every extracted import/re-export statement across the repository."""
    all_configs = discover_project_configs(root_dir)
    resolved_list: list[ResolvedDependency] = []

    for file_id in sorted(parsed_files.keys(), key=lambda fid: parsed_files[fid].rel_path):
        parsed = parsed_files[file_id]
        applicable_configs = _configs_for_file(parsed.rel_path, all_configs)

        for imp in parsed.imports:
            spec = imp.module_specifier.strip()
            is_relative = spec.startswith("./") or spec.startswith("../") or spec in {".", ".."}

            if is_relative:
                source_dir = posixpath.dirname(parsed.rel_path)
                joined = posixpath.join(source_dir, spec) if source_dir else spec
                normalized = posixpath.normpath(joined)

                if normalized == ".." or normalized.startswith("../"):
                    resolved_list.append(
                        ResolvedDependency(
                            source_file_id=file_id,
                            source_path=parsed.rel_path,
                            module_specifier=spec,
                            dependency_type=imp.dependency_type,
                            specifiers=imp.specifiers,
                            is_type_only=imp.is_type_only,
                            line=imp.line,
                            category="internal",
                            resolution_status="unresolved",
                            resolution_note="Relative import escapes repository root",
                        )
                    )
                    continue

                fid, tpath, smethod, atype = _resolve_candidate_or_asset(
                    normalized, scan, root_dir
                )
                if fid and tpath:
                    resolved_list.append(
                        ResolvedDependency(
                            source_file_id=file_id,
                            source_path=parsed.rel_path,
                            module_specifier=spec,
                            dependency_type=imp.dependency_type,
                            specifiers=imp.specifiers,
                            is_type_only=imp.is_type_only,
                            line=imp.line,
                            category="internal",
                            resolution_status="resolved",
                            resolution_method=smethod or "relative",
                            is_alias=False,
                            target_file_id=fid,
                            target_path=tpath,
                        )
                    )
                elif atype and tpath:
                    resolved_list.append(
                        ResolvedDependency(
                            source_file_id=file_id,
                            source_path=parsed.rel_path,
                            module_specifier=spec,
                            dependency_type=imp.dependency_type,
                            specifiers=imp.specifiers,
                            is_type_only=imp.is_type_only,
                            line=imp.line,
                            category="asset",
                            resolution_status="asset",
                            resolution_method="asset",
                            is_alias=False,
                            target_path=tpath,
                            asset_type=atype,
                            resolution_note=f"Non-code asset ({atype})",
                        )
                    )
                else:
                    resolved_list.append(
                        ResolvedDependency(
                            source_file_id=file_id,
                            source_path=parsed.rel_path,
                            module_specifier=spec,
                            dependency_type=imp.dependency_type,
                            specifiers=imp.specifiers,
                            is_type_only=imp.is_type_only,
                            line=imp.line,
                            category="internal",
                            resolution_status="unresolved",
                            resolution_note=f"Target module not found for '{spec}'",
                        )
                    )
                continue

            # Check tsconfig / jsconfig / bundler aliases before treating as external
            fid, tpath, smethod, atype, matched_alias, cfg_source = _resolve_tsconfig_alias(
                specifier=spec,
                configs=applicable_configs,
                scan=scan,
                root_dir=root_dir,
            )
            if fid and tpath:
                resolved_list.append(
                    ResolvedDependency(
                        source_file_id=file_id,
                        source_path=parsed.rel_path,
                        module_specifier=spec,
                        dependency_type=imp.dependency_type,
                        specifiers=imp.specifiers,
                        is_type_only=imp.is_type_only,
                        line=imp.line,
                        category="internal",
                        resolution_status="resolved",
                        resolution_method=f"alias:{smethod}" if smethod else "alias",
                        is_alias=True,
                        target_file_id=fid,
                        target_path=tpath,
                        resolution_note=f"Resolved via {cfg_source}",
                    )
                )
            elif atype and tpath:
                resolved_list.append(
                    ResolvedDependency(
                        source_file_id=file_id,
                        source_path=parsed.rel_path,
                        module_specifier=spec,
                        dependency_type=imp.dependency_type,
                        specifiers=imp.specifiers,
                        is_type_only=imp.is_type_only,
                        line=imp.line,
                        category="asset",
                        resolution_status="asset",
                        resolution_method="alias:asset",
                        is_alias=True,
                        target_path=tpath,
                        asset_type=atype,
                        resolution_note=f"Non-code asset resolved via {cfg_source}",
                    )
                )
            elif matched_alias:
                resolved_list.append(
                    ResolvedDependency(
                        source_file_id=file_id,
                        source_path=parsed.rel_path,
                        module_specifier=spec,
                        dependency_type=imp.dependency_type,
                        specifiers=imp.specifiers,
                        is_type_only=imp.is_type_only,
                        line=imp.line,
                        category="internal",
                        resolution_status="unresolved",
                        is_alias=True,
                        resolution_note=f"Matched alias in {cfg_source} but target not found for '{spec}'",
                    )
                )
            elif spec.startswith("/") or spec.startswith("#"):
                resolved_list.append(
                    ResolvedDependency(
                        source_file_id=file_id,
                        source_path=parsed.rel_path,
                        module_specifier=spec,
                        dependency_type=imp.dependency_type,
                        specifiers=imp.specifiers,
                        is_type_only=imp.is_type_only,
                        line=imp.line,
                        category="internal",
                        resolution_status="unresolved",
                        resolution_note=f"Internal/subpath import could not be resolved: '{spec}'",
                    )
                )
            else:
                resolved_list.append(
                    ResolvedDependency(
                        source_file_id=file_id,
                        source_path=parsed.rel_path,
                        module_specifier=spec,
                        dependency_type=imp.dependency_type,
                        specifiers=imp.specifiers,
                        is_type_only=imp.is_type_only,
                        line=imp.line,
                        category="external",
                        resolution_status="external",
                        resolution_method="external",
                        package_name=_extract_package_name(spec),
                    )
                )

    return resolved_list
