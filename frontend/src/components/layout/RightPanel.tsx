import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Crosshair,
  FileCode2,
  GitBranch,
  Loader2,
} from "lucide-react";
import type { FileDetailResponse } from "../../types/api";
import { formatBytes } from "../../utils/format";

interface RightPanelProps {
  fileDetail: FileDetailResponse | null;
  isLoading: boolean;
  onSelectFile: (fileId: string) => void;
  onAnalyzeImpact: (fileId: string) => void;
  onLocateOnGraph: (fileId: string) => void;
}

export function RightPanel({
  fileDetail,
  isLoading,
  onSelectFile,
  onAnalyzeImpact,
  onLocateOnGraph,
}: RightPanelProps) {
  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-zinc-200 bg-[#FAFAFA]">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-200 px-3.5">
        <span className="text-[11px] font-semibold tracking-wider text-zinc-600 uppercase">
          File Inspector
        </span>
        {fileDetail && (
          <span className="font-mono text-[10.5px] text-zinc-500">
            {fileDetail.extension}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center gap-2 text-[12px] text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
            <span>Loading file details...</span>
          </div>
        ) : !fileDetail ? (
          <div className="flex h-full flex-col items-center justify-center px-5 text-center">
            <FileCode2 className="mb-2 h-5 w-5 text-zinc-400" strokeWidth={1.5} />
            <p className="text-[12px] font-medium text-zinc-700">No file selected</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500">
              Select a file from the Repository Explorer, Overview, or Dependency Graph
              to inspect its imports, exports, dependents, and change impact.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-200">
            {/* File Identity & Actions */}
            <div className="p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-mono text-[13px] font-semibold text-zinc-900">
                    {fileDetail.name}
                  </div>
                  <div
                    className="mt-0.5 break-all font-mono text-[11px] text-zinc-500"
                    title={fileDetail.path}
                  >
                    {fileDetail.path}
                  </div>
                </div>
              </div>

              <dl className="mt-2.5 grid grid-cols-3 gap-2 border-y border-zinc-200 py-2 font-mono text-[11px]">
                <div>
                  <dt className="text-[10px] text-zinc-500">Extension</dt>
                  <dd className="text-zinc-900">{fileDetail.extension}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-zinc-500">File Size</dt>
                  <dd className="text-zinc-900">{formatBytes(fileDetail.size_bytes)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-zinc-500">Lines</dt>
                  <dd className="text-zinc-900">{fileDetail.line_count}</dd>
                </div>
              </dl>

              {(fileDetail.in_cycle || fileDetail.has_unresolved || fileDetail.parse_error) && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {fileDetail.in_cycle && (
                    <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800">
                      in circular dependency
                    </span>
                  )}
                  {fileDetail.has_unresolved && (
                    <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800">
                      unresolved imports
                    </span>
                  )}
                  {fileDetail.parse_error && (
                    <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 font-mono text-[10px] text-red-800">
                      <AlertTriangle className="h-3 w-3" />
                      syntax error
                    </span>
                  )}
                </div>
              )}

              {fileDetail.parse_error && (
                <p className="mt-2 font-mono text-[11px] text-red-700">
                  {fileDetail.parse_error}
                </p>
              )}

              <div className="mt-3 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onAnalyzeImpact(fileDetail.file_id)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded bg-zinc-900 px-2.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-zinc-800"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  <span>What Breaks If...?</span>
                </button>
                <button
                  type="button"
                  onClick={() => onLocateOnGraph(fileDetail.file_id)}
                  title="Highlight file on dependency graph"
                  className="inline-flex items-center justify-center rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Dependency Counts */}
            <div className="grid grid-cols-2 divide-x divide-zinc-200 bg-white text-center">
              <div className="px-3 py-2.5">
                <div className="text-[10.5px] text-zinc-500">Outgoing Deps</div>
                <div className="mt-0.5 font-mono text-[15px] font-semibold text-zinc-900">
                  {fileDetail.outgoing_count}
                </div>
                <div className="font-mono text-[10px] text-zinc-400">
                  {fileDetail.transitive_dependency_count} transitive
                </div>
              </div>
              <div className="px-3 py-2.5">
                <div className="text-[10.5px] text-zinc-500">Dependent Files</div>
                <div className="mt-0.5 font-mono text-[15px] font-semibold text-zinc-900">
                  {fileDetail.dependent_count}
                </div>
                <div className="font-mono text-[10px] text-zinc-400">
                  {fileDetail.transitive_dependent_count} transitive
                </div>
              </div>
            </div>

            {/* Direct Dependencies */}
            <div className="p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-600 uppercase">
                <ArrowUpRight className="h-3.5 w-3.5 text-zinc-500" />
                <span>Direct Dependencies ({fileDetail.direct_dependencies.length})</span>
              </div>
              {fileDetail.direct_dependencies.length === 0 ? (
                <p className="mt-1.5 text-[11.5px] text-zinc-400">
                  No outgoing internal dependencies.
                </p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {fileDetail.direct_dependencies.map((dep) => (
                    <li key={dep.file_id}>
                      <button
                        type="button"
                        onClick={() => onSelectFile(dep.file_id)}
                        className="block w-full truncate rounded px-1.5 py-1 text-left font-mono text-[11.5px] text-zinc-800 hover:bg-zinc-200/60 hover:text-blue-700"
                        title={dep.path}
                      >
                        {dep.path}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Reverse Dependencies */}
            <div className="p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-600 uppercase">
                <ArrowDownLeft className="h-3.5 w-3.5 text-zinc-500" />
                <span>Reverse Dependencies ({fileDetail.reverse_dependencies.length})</span>
              </div>
              {fileDetail.reverse_dependencies.length === 0 ? (
                <p className="mt-1.5 text-[11.5px] text-zinc-400">
                  No internal files import this file.
                </p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {fileDetail.reverse_dependencies.map((dep) => (
                    <li key={dep.file_id}>
                      <button
                        type="button"
                        onClick={() => onSelectFile(dep.file_id)}
                        className="block w-full truncate rounded px-1.5 py-1 text-left font-mono text-[11.5px] text-zinc-800 hover:bg-zinc-200/60 hover:text-blue-700"
                        title={dep.path}
                      >
                        {dep.path}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Import Statements */}
            <div className="p-3.5">
              <div className="text-[11px] font-semibold tracking-wider text-zinc-600 uppercase">
                Import Statements ({fileDetail.import_statements.length})
              </div>
              {fileDetail.import_statements.length === 0 ? (
                <p className="mt-1.5 text-[11.5px] text-zinc-400">
                  No import or re-export statements found.
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {fileDetail.import_statements.map((stmt, idx) => {
                    const statusStyle =
                      stmt.resolution_status === "resolved"
                        ? "text-emerald-700"
                        : stmt.resolution_status === "asset"
                          ? "text-blue-700"
                          : stmt.resolution_status === "external"
                            ? "text-zinc-500"
                            : "text-amber-700";
                    return (
                      <li
                        key={`${stmt.line}-${stmt.module_specifier}-${idx}`}
                        className="rounded border border-zinc-200 bg-white px-2.5 py-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span className="truncate font-medium text-zinc-900">
                            {stmt.module_specifier}
                          </span>
                          <span className="shrink-0 text-zinc-400">L{stmt.line}</span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-[10px]">
                          <span className="text-zinc-500">
                            {stmt.dependency_type}
                            {stmt.is_alias ? " · alias" : ""}
                          </span>
                          <span className={statusStyle}>{stmt.resolution_status}</span>
                        </div>
                        {stmt.specifiers.length > 0 && (
                          <div className="mt-1 truncate font-mono text-[10px] text-zinc-500">
                            {stmt.specifiers.join(", ")}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Exports */}
            <div className="p-3.5">
              <div className="text-[11px] font-semibold tracking-wider text-zinc-600 uppercase">
                Exports ({fileDetail.exports.length})
              </div>
              {fileDetail.exports.length === 0 ? (
                <p className="mt-1.5 text-[11.5px] text-zinc-400">
                  No ES module exports declared.
                </p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {fileDetail.exports.map((exp, idx) => (
                    <li
                      key={`${exp.name}-${exp.line}-${idx}`}
                      className="flex items-center justify-between font-mono text-[11px]"
                    >
                      <span className="truncate text-zinc-800">{exp.name}</span>
                      <span className="shrink-0 text-zinc-400">
                        {exp.kind} · L{exp.line}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
