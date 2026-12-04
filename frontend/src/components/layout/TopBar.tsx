import { PanelRight, RefreshCw, Trash2 } from "lucide-react";
import type { HealthResponse } from "../../types/api";

interface TopBarProps {
  repositoryName: string | null;
  analysisStatus: string;
  health: HealthResponse | null;
  isCheckingHealth: boolean;
  onRefreshHealth: () => void;
  onCloseRepository?: () => void;
  isRightPanelOpen: boolean;
  onToggleRightPanel: () => void;
}

export function TopBar({
  repositoryName,
  analysisStatus,
  health,
  isCheckingHealth,
  onRefreshHealth,
  onCloseRepository,
  isRightPanelOpen,
  onToggleRightPanel,
}: TopBarProps) {
  return (
    <header className="flex h-11 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2 text-[12.5px]">
          <span className="text-zinc-500">Repository:</span>
          <span className="truncate font-mono font-medium text-zinc-900">
            {repositoryName ?? "None loaded"}
          </span>
        </div>
        <span className="h-3.5 w-px bg-zinc-200" />
        <div className="flex items-center gap-1.5 text-[12px] text-zinc-600">
          <span>Status:</span>
          <span className="font-mono text-[11.5px] text-zinc-800">{analysisStatus}</span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {repositoryName && onCloseRepository && (
          <button
            type="button"
            onClick={onCloseRepository}
            title="Delete temporary session and close repository"
            className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-1 text-[11.5px] font-medium text-zinc-600 hover:border-red-300 hover:text-red-700"
          >
            <Trash2 className="h-3 w-3" />
            <span className="hidden sm:inline">Close</span>
          </button>
        )}

        <button
          type="button"
          onClick={onRefreshHealth}
          disabled={isCheckingHealth}
          title="Check backend health"
          className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3 w-3 text-zinc-500 ${isCheckingHealth ? "animate-spin" : ""}`}
          />
          <span>{health ? `API v${health.version}` : "Check API"}</span>
        </button>

        <button
          type="button"
          onClick={onToggleRightPanel}
          title={isRightPanelOpen ? "Hide file inspector" : "Show file inspector"}
          className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11.5px] font-medium transition-colors ${
            isRightPanelOpen
              ? "border-zinc-300 bg-zinc-100 text-zinc-900"
              : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
          }`}
        >
          <PanelRight className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Inspector</span>
        </button>
      </div>
    </header>
  );
}
