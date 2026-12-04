"""AST-based JavaScript and TypeScript dependency parser using Babel."""

from __future__ import annotations

import json
import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

from app.services.file_filter import ScannedFileRecord

PARSER_SCRIPT_PATH = Path(__file__).resolve().parent.parent / "parsers" / "parse_js_ts.mjs"


class ParserRuntimeError(Exception):
    """Raised when the Babel parser subprocess cannot execute."""


@dataclass
class RawImportStatement:
    """Extracted raw import or re-export statement from AST."""

    module_specifier: str
    dependency_type: str
    specifiers: list[str]
    is_type_only: bool
    line: int


@dataclass
class ExportSymbol:
    """Extracted export declaration metadata."""

    name: str
    kind: str
    line: int


@dataclass
class ParsedFileResult:
    """Complete AST parse output for a single JS/TS file."""

    file_id: str
    rel_path: str
    imports: list[RawImportStatement] = field(default_factory=list)
    exports: list[ExportSymbol] = field(default_factory=list)
    parse_error: str | None = None


def parse_source_files(records: list[ScannedFileRecord]) -> dict[str, ParsedFileResult]:
    """Parse a batch of JS/TS files via @babel/parser in a single subprocess invocation."""
    if not records:
        return {}

    node_exe = shutil.which("node")
    if not node_exe:
        raise ParserRuntimeError("Node.js runtime is required for Babel AST parsing.")
    if not PARSER_SCRIPT_PATH.exists():
        raise ParserRuntimeError(f"Parser script missing at {PARSER_SCRIPT_PATH}")

    payload = [
        {
            "fileId": rec.file_id,
            "absPath": str(rec.abs_path),
            "relPath": rec.rel_path,
            "extension": rec.extension,
        }
        for rec in records
    ]

    completed = subprocess.run(
        [node_exe, str(PARSER_SCRIPT_PATH)],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=120,
        check=False,
    )

    if completed.returncode != 0:
        raise ParserRuntimeError(
            f"Babel AST parser exited with code {completed.returncode}: {completed.stderr.strip()}"
        )

    try:
        decoded = json.loads(completed.stdout)
    except json.JSONDecodeError as exc:
        raise ParserRuntimeError(f"Invalid JSON returned by AST parser: {exc}") from exc

    parsed_by_id: dict[str, ParsedFileResult] = {}
    for item in decoded.get("results", []):
        imports = [
            RawImportStatement(
                module_specifier=imp["moduleSpecifier"],
                dependency_type=imp["dependencyType"],
                specifiers=list(imp.get("specifiers", [])),
                is_type_only=bool(imp.get("isTypeOnly", False)),
                line=int(imp.get("line", 1)),
            )
            for imp in item.get("imports", [])
        ]
        exports = [
            ExportSymbol(
                name=exp["name"],
                kind=exp["kind"],
                line=int(exp.get("line", 1)),
            )
            for exp in item.get("exports", [])
        ]
        parsed_by_id[item["fileId"]] = ParsedFileResult(
            file_id=item["fileId"],
            rel_path=item["relPath"],
            imports=imports,
            exports=exports,
            parse_error=item.get("parseError"),
        )

    return parsed_by_id
