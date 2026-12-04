import { ChevronDown, ChevronUp, Terminal } from "lucide-react";
import type { LogEntry } from "../../types/api";

interface BottomLogPanelProps {
  logs: LogEntry[];
  isExpanded: boolean;
  onToggleExpand: () => void;
}

export function BottomLogPanel({
  logs,
  isExpanded,
  onToggleExpand,
}: BottomLogPanelProps) {
  return (
    <section
      aria-label="Analysis Logs"
      className={`shrink-0 border-t border-zinc-200 bg-white flex flex-col transition-all ${
        isExpanded ? "h-36" : "h-8"
      }`}
    >
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-zinc-100 px-3.5">
        <div className="flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5 text-zinc-500" />
          <span className="text-[11.5px] font-medium text-zinc-700">
            Analysis Logs & Warnings
          </span>
          <span className="rounded bg-zinc-100 px-1.5 py-0.2 font-mono text-[10.5px] text-zinc-600">
            {logs.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleExpand}
          className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-800"
        >
          <span>{isExpanded ? "Collapse" : "Expand"}</span>
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {isExpanded && (
        <div className="flex-1 overflow-y-auto px-3.5 py-1.5 font-mono text-[11.5px]">
          {logs.length === 0 ? (
            <div className="py-2 text-zinc-400">No log entries recorded.</div>
          ) : (
            <ul className="space-y-0.5">
              {logs.map((entry) => {
                const levelColor =
                  entry.level === "error"
                    ? "text-red-700"
                    : entry.level === "warn"
                      ? "text-amber-700"
                      : "text-zinc-500";
                return (
                  <li key={entry.id} className="flex items-baseline gap-2.5 leading-5">
                    <span className="shrink-0 text-zinc-400">{entry.timestamp}</span>
                    <span className={`w-10 shrink-0 uppercase ${levelColor}`}>
                      {entry.level}
                    </span>
                    <span className="text-zinc-800">{entry.message}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
