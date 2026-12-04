import { useEffect, useState } from "react";
import { ArrowRight, Crosshair, GitBranch, Info, Loader2 } from "lucide-react";
import { fetchChangeImpact } from "../../api/client";
import type {
  FileEntry,
  ImpactAction,
  ImpactAnalysisResponse,
  ImpactedFileItem,
} from "../../types/api";

interface ImpactViewProps {
  projectId: string;
  analyzedFiles: FileEntry[];
  selectedFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onHighlightImpactOnGraph: (impact: ImpactAnalysisResponse) => void;
  onLog: (level: "info" | "warn" | "error", message: string) => void;
}

const ACTION_OPTIONS: Array<{
  id: ImpactAction;
  label: string;
  hint: string;
}> = [
  { id: "modify", label: "Modify this file", hint: "Signature, export, or behavior change" },
  { id: "remove", label: "Remove this file", hint: "Delete module from codebase" },
  { id: "rename", label: "Rename this file", hint: "Change filename or directory path" },
];

function ImpactListSection({
  title,
  emptyLabel,
  items,
  badgeClass,
  onSelectFile,
}: {
  title: string;
  emptyLabel: string;
  items: ImpactedFileItem[];
  badgeClass: string;
  onSelectFile: (fileId: string) => void;
}) {
  return (
    <section className="border-b border-zinc-200 py-5 last:border-b-0">
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-semibold text-zinc-900">{title}</h2>
        <span className="font-mono text-[11px] text-zinc-500">
          {items.length} file(s)
        </span>
      </div>

      {items.length === 0 ? (
        <p className="mt-2.5 text-[12px] text-zinc-500">{emptyLabel}</p>
      ) : (
        <ul className="mt-3 divide-y divide-zinc-100">
          {items.map((item) => (
            <li key={item.file_id} className="py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectFile(item.file_id)}
                    className="truncate font-mono text-[12px] font-medium text-zinc-900 hover:text-blue-700"
                  >
                    {item.path}
                  </button>
                  <span
                    className={`rounded px-1.5 py-0.2 font-mono text-[10px] ${badgeClass}`}
                  >
                    depth {item.distance}
                  </span>
                </div>

                {item.dependency_types.length > 0 && (
                  <span className="font-mono text-[10.5px] text-zinc-500">
                    {item.dependency_types.join(", ")}
                  </span>
                )}
              </div>

              {item.chains.length > 0 && (
                <div className="mt-1.5 space-y-1 pl-2">
                  {item.chains.map((chain, cIdx) => (
                    <div
                      key={cIdx}
                      className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-zinc-600"
                    >
                      {chain.paths.map((segment, sIdx) => (
                        <span key={`${sIdx}-${segment}`} className="inline-flex items-center gap-1">
                          {sIdx > 0 && (
                            <ArrowRight className="h-3 w-3 shrink-0 text-zinc-400" />
                          )}
                          <span
                            className={
                              sIdx === chain.paths.length - 1
                                ? "font-medium text-zinc-900"
                                : ""
                            }
                          >
                            {segment}
                          </span>
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ImpactView({
  projectId,
  analyzedFiles,
  selectedFileId,
  onSelectFile,
  onHighlightImpactOnGraph,
  onLog,
}: ImpactViewProps) {
  const [action, setAction] = useState<ImpactAction>("modify");
  const [impact, setImpact] = useState<ImpactAnalysisResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveFileId = selectedFileId ?? analyzedFiles[0]?.file_id ?? null;

  useEffect(() => {
    if (!effectiveFileId) {
      setImpact(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    fetchChangeImpact(projectId, effectiveFileId, action)
      .then((res) => {
        if (!cancelled) {
          setImpact(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : "Impact analysis failed.";
          setError(msg);
          onLog("error", `Change impact analysis failed: ${msg}`);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, effectiveFileId, action, onLog]);

  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Crosshair className="h-4 w-4 text-blue-700" strokeWidth={1.75} />
            <h1 className="text-[17px] font-semibold tracking-tight text-zinc-900">
              What Breaks If...? — Change Impact Analysis
            </h1>
          </div>
          <p className="mt-1 text-[12.5px] text-zinc-500">
            Reverse graph traversal showing direct and transitive dependency impact
            across the repository.
          </p>
        </div>

        {impact && (
          <button
            type="button"
            onClick={() => onHighlightImpactOnGraph(impact)}
            className="inline-flex items-center gap-1.5 rounded bg-zinc-900 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-zinc-800"
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span>Highlight on Graph</span>
          </button>
        )}
      </div>

      {/* Controls: Target File + Hypothetical Action */}
      <div className="grid grid-cols-1 gap-4 border-b border-zinc-200 py-5 md:grid-cols-2">
        <div>
          <label
            htmlFor="impact-file-select"
            className="block text-[11px] font-semibold tracking-wider text-zinc-500 uppercase"
          >
            Target File
          </label>
          <select
            id="impact-file-select"
            value={effectiveFileId ?? ""}
            onChange={(e) => onSelectFile(e.target.value)}
            className="mt-1.5 w-full rounded border border-zinc-300 bg-white px-3 py-1.5 font-mono text-[12px] text-zinc-900 focus:border-blue-600 focus:outline-none"
          >
            {analyzedFiles.map((file) => (
              <option key={file.file_id} value={file.file_id}>
                {file.path} ({file.dependent_count} direct dependents)
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
            Hypothetical Action
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5">
            {ACTION_OPTIONS.map((opt) => {
              const active = action === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAction(opt.id)}
                  title={opt.hint}
                  className={`rounded border px-2.5 py-1.5 text-center text-[11.5px] font-medium transition-colors ${
                    active
                      ? "border-blue-600 bg-blue-50/70 text-blue-900"
                      : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Loading / Error */}
      {isLoading && (
        <div className="flex items-center gap-2 py-8 text-[12.5px] text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
          <span>Computing reverse dependency chains...</span>
        </div>
      )}

      {error && (
        <div className="mt-4 rounded border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-800">
          {error}
        </div>
      )}

      {/* Results */}
      {!isLoading && impact && (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-3 divide-x divide-zinc-200 border-b border-zinc-200 py-4">
            <div className="pr-4">
              <div className="text-[11px] font-medium text-zinc-500">
                Potentially Affected Files
              </div>
              <div className="mt-1 font-mono text-[22px] font-semibold text-zinc-900">
                {impact.total_potentially_affected}
              </div>
            </div>
            <div className="px-4">
              <div className="text-[11px] font-medium text-zinc-500">
                Direct Impact
              </div>
              <div
                className={`mt-1 font-mono text-[22px] font-semibold ${
                  impact.direct_impact_count > 0 ? "text-red-700" : "text-zinc-900"
                }`}
              >
                {impact.direct_impact_count}
              </div>
            </div>
            <div className="pl-4">
              <div className="text-[11px] font-medium text-zinc-500">
                Indirect Impact
              </div>
              <div
                className={`mt-1 font-mono text-[22px] font-semibold ${
                  impact.indirect_impact_count > 0 ? "text-amber-700" : "text-zinc-900"
                }`}
              >
                {impact.indirect_impact_count}
              </div>
            </div>
          </div>

          {/* Deterministic Explanation & Static Disclaimer */}
          <div className="border-b border-zinc-200 py-4">
            <p className="text-[12.5px] leading-relaxed text-zinc-800">
              {impact.action_summary}
            </p>
            <div className="mt-2.5 flex items-start gap-2 text-[11.5px] text-zinc-500">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span>{impact.disclaimer}</span>
            </div>
          </div>

          {/* Direct & Indirect Impact Lists */}
          <ImpactListSection
            title="Direct Impact (Immediate Importers)"
            emptyLabel="No files directly import or re-export this file."
            items={impact.direct_affected}
            badgeClass="bg-red-50 text-red-800 border border-red-200"
            onSelectFile={onSelectFile}
          />

          <ImpactListSection
            title="Indirect Impact (Transitive Dependents)"
            emptyLabel="No indirect transitive dependents found."
            items={impact.indirect_affected}
            badgeClass="bg-amber-50 text-amber-800 border border-amber-200"
            onSelectFile={onSelectFile}
          />
        </>
      )}
    </div>
  );
}
