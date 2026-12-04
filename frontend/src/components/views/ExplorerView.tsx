import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileX2,
  Folder,
  FolderOpen,
  Search,
} from "lucide-react";
import type { FileTreeNode, RepositoryFilesResponse } from "../../types/api";
import { formatBytes } from "../../utils/format";

interface ExplorerViewProps {
  filesData: RepositoryFilesResponse;
  selectedFileId: string | null;
  onSelectFile: (fileId: string) => void;
}

type ExplorerFilter = "all" | "analyzed" | "with_deps" | "ignored";

function matchesFilter(
  node: FileTreeNode,
  query: string,
  filter: ExplorerFilter
): boolean {
  if (node.kind === "file") {
    const qOk = !query || node.path.toLowerCase().includes(query);
    if (!qOk) return false;
    if (filter === "analyzed") return node.status === "analyzed";
    if (filter === "with_deps") return node.status === "analyzed" && node.has_dependencies;
    if (filter === "ignored") return node.status === "ignored";
    return true;
  }

  if (node.status === "ignored" && node.ignore_reason === "ignored_directory") {
    if (filter === "analyzed" || filter === "with_deps") return false;
    return !query || node.path.toLowerCase().includes(query);
  }

  return node.children.some((child) => matchesFilter(child, query, filter));
}

export function ExplorerView({
  filesData,
  selectedFileId,
  onSelectFile,
}: ExplorerViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<ExplorerFilter>("all");
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(() => new Set());

  const queryLower = searchQuery.trim().toLowerCase();

  const toggleDir = (dirId: string) => {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirId)) next.delete(dirId);
      else next.add(dirId);
      return next;
    });
  };

  const visibleTopNodes = useMemo(
    () => filesData.tree.filter((n) => matchesFilter(n, queryLower, filter)),
    [filesData.tree, filter, queryLower]
  );

  const renderNode = (node: FileTreeNode, depth: number) => {
    if (!matchesFilter(node, queryLower, filter)) return null;

    if (node.kind === "directory") {
      const isIgnoredDir = node.ignore_reason === "ignored_directory";
      const isExpanded = queryLower.length > 0 || !collapsedDirs.has(node.id);
      const visibleChildren = node.children.filter((c) =>
        matchesFilter(c, queryLower, filter)
      );

      return (
        <div key={node.id}>
          <button
            type="button"
            onClick={() => !isIgnoredDir && toggleDir(node.id)}
            style={{ paddingLeft: `${depth * 16 + 12}px` }}
            className={`flex w-full items-center justify-between py-1 pr-3 text-left text-[12px] hover:bg-zinc-100/70 ${
              isIgnoredDir ? "cursor-default text-zinc-400" : "text-zinc-800"
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {!isIgnoredDir ? (
                isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                )
              ) : (
                <span className="w-3.5 shrink-0" />
              )}
              {isExpanded && !isIgnoredDir ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              ) : (
                <Folder
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isIgnoredDir ? "text-zinc-300" : "text-zinc-500"
                  }`}
                />
              )}
              <span className="truncate font-mono">{node.name}</span>
            </span>
            {isIgnoredDir && (
              <span className="shrink-0 font-mono text-[10.5px] text-zinc-400">
                ignored directory
              </span>
            )}
          </button>
          {isExpanded &&
            !isIgnoredDir &&
            visibleChildren.map((child) => renderNode(child, depth + 1))}
        </div>
      );
    }

    const isAnalyzed = node.status === "analyzed" && node.file_id;
    const isSelected = Boolean(isAnalyzed && node.file_id === selectedFileId);

    return (
      <button
        key={node.id}
        type="button"
        disabled={!isAnalyzed}
        onClick={() => isAnalyzed && node.file_id && onSelectFile(node.file_id)}
        style={{ paddingLeft: `${depth * 16 + 28}px` }}
        className={`flex w-full items-center justify-between py-1 pr-4 text-left text-[12px] transition-colors ${
          isSelected
            ? "bg-blue-50/70 text-blue-900"
            : isAnalyzed
              ? "text-zinc-800 hover:bg-zinc-100/70"
              : "cursor-default text-zinc-400"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {isAnalyzed ? (
            <FileCode2
              className={`h-3.5 w-3.5 shrink-0 ${
                node.has_dependencies ? "text-blue-700" : "text-zinc-400"
              }`}
            />
          ) : (
            <FileX2 className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
          )}
          <span className="truncate font-mono">{node.name}</span>
          {node.extension && (
            <span className="shrink-0 rounded bg-zinc-100 px-1 py-0.2 font-mono text-[10px] text-zinc-500">
              {node.extension}
            </span>
          )}
        </span>

        <span className="flex shrink-0 items-center gap-2 font-mono text-[10.5px]">
          {isAnalyzed ? (
            <>
              {node.in_cycle && (
                <span className="rounded bg-amber-50 px-1.5 py-0.2 text-amber-800">
                  cycle
                </span>
              )}
              {node.has_unresolved && (
                <span className="rounded bg-amber-50 px-1.5 py-0.2 text-amber-800">
                  unresolved
                </span>
              )}
              {node.has_dependencies ? (
                <span className="text-zinc-600">{node.dependency_count} deps</span>
              ) : (
                <span className="text-zinc-400">0 deps</span>
              )}
              <span className="text-zinc-400">·</span>
              <span className="text-zinc-500">{node.line_count}L</span>
              <span className="text-zinc-400">{formatBytes(node.size_bytes)}</span>
            </>
          ) : (
            <span className="text-zinc-400">
              {node.ignore_reason?.replace(/_/g, " ") ?? "ignored"}
            </span>
          )}
        </span>
      </button>
    );
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header & Metrics Bar */}
      <div className="border-b border-zinc-200 px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[16px] font-semibold text-zinc-900">
              Repository Explorer
            </h1>
            <p className="mt-0.5 text-[12px] text-zinc-500">
              <span className="font-mono text-zinc-800">
                {filesData.analyzed_file_count}
              </span>{" "}
              analyzed files ·{" "}
              <span className="font-mono text-zinc-700">
                {filesData.ignored_file_count}
              </span>{" "}
              ignored files ·{" "}
              <span className="font-mono text-zinc-700">
                {filesData.total_files_scanned}
              </span>{" "}
              total scanned
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search file path..."
                className="w-52 rounded border border-zinc-200 bg-white py-1 pr-2.5 pl-7 font-mono text-[11.5px] text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center rounded border border-zinc-200 bg-[#F8F8F7] p-0.5 text-[11.5px]">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "analyzed", label: "Analyzed" },
                  { id: "with_deps", label: "With Deps" },
                  { id: "ignored", label: "Ignored" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`rounded px-2 py-0.5 font-medium ${
                    filter === opt.id
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Tree List */}
      <div className="min-h-0 flex-1 overflow-y-auto py-2">
        {visibleTopNodes.length === 0 ? (
          <div className="px-6 py-8 text-center text-[12.5px] text-zinc-500">
            No files match the current filter.
          </div>
        ) : (
          visibleTopNodes.map((node) => renderNode(node, 0))
        )}
      </div>
    </div>
  );
}
