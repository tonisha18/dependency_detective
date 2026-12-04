import { ArrowRight, CheckCircle2, GitBranch, RefreshCw } from "lucide-react";
import type { DependencyCycleItem, RepositoryCyclesResponse } from "../../types/api";

interface CyclesViewProps {
  cyclesData: RepositoryCyclesResponse;
  onSelectFile: (fileId: string) => void;
  onHighlightCycleOnGraph: (cycle: DependencyCycleItem) => void;
}

export function CyclesView({
  cyclesData,
  onSelectFile,
  onHighlightCycleOnGraph,
}: CyclesViewProps) {
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-amber-700" strokeWidth={1.75} />
            <h1 className="text-[17px] font-semibold tracking-tight text-zinc-900">
              Circular Dependency Report
            </h1>
          </div>
          <p className="mt-1 text-[12.5px] text-zinc-500">
            <span className="font-mono text-zinc-900">
              {cyclesData.circular_dependency_count}
            </span>{" "}
            directed cycle(s) detected across{" "}
            <span className="font-mono text-zinc-900">
              {cyclesData.files_in_cycles_count}
            </span>{" "}
            participating file(s).
          </p>
        </div>
      </div>

      {cyclesData.truncated && (
        <div className="mt-4 rounded border border-amber-200 bg-amber-50 px-3.5 py-2 text-[12px] text-amber-900">
          Displaying the first {cyclesData.cycles.length} simple cycles. Additional
          cycles exist in dense strongly connected components.
        </div>
      )}

      {cyclesData.cycles.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <CheckCircle2 className="h-6 w-6 text-emerald-700" strokeWidth={1.5} />
          <p className="mt-2.5 text-[13px] font-medium text-zinc-900">
            No circular dependencies detected
          </p>
          <p className="mt-1 max-w-md text-[12px] text-zinc-500">
            The internal module dependency graph is a directed acyclic graph (DAG).
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-zinc-200">
          {cyclesData.cycles.map((cycle) => (
            <li key={cycle.cycle_id} className="py-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-[12px] font-semibold text-zinc-900">
                    {cycle.cycle_id}
                  </span>
                  <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.2 font-mono text-[10.5px] text-amber-800">
                    {cycle.length} module(s)
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onHighlightCycleOnGraph(cycle)}
                  className="inline-flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-2.5 py-1 text-[11.5px] font-medium text-zinc-800 hover:bg-zinc-50"
                >
                  <GitBranch className="h-3 w-3 text-blue-700" />
                  <span>Highlight on Graph</span>
                </button>
              </div>

              {/* Cycle Chain */}
              <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded border border-zinc-200 bg-[#FAFAFA] px-3 py-2 font-mono text-[11.5px] text-zinc-800">
                {cycle.cycle_path.map((segment, idx) => (
                  <span key={`${idx}-${segment}`} className="inline-flex items-center gap-1.5">
                    {idx > 0 && (
                      <ArrowRight className="h-3 w-3 shrink-0 text-amber-700" />
                    )}
                    <span>{segment}</span>
                  </span>
                ))}
              </div>

              {/* Participating Files */}
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-zinc-500">Inspect file:</span>
                {cycle.files.map((file) => (
                  <button
                    key={file.file_id}
                    type="button"
                    onClick={() => onSelectFile(file.file_id)}
                    className="rounded border border-zinc-200 bg-white px-2 py-0.5 font-mono text-[11px] text-zinc-700 hover:border-blue-500 hover:text-blue-700"
                  >
                    {file.path}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
