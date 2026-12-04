import {
  Activity,
  Crosshair,
  FolderInput,
  FolderTree,
  GitBranch,
  Network,
  RefreshCw,
} from "lucide-react";
import type { HealthResponse, NavigationView } from "../../types/api";

interface SidebarProps {
  activeView: NavigationView;
  onSelectView: (view: NavigationView) => void;
  hasProject: boolean;
  health: HealthResponse | null;
  healthError: string | null;
}

const NAV_ITEMS: Array<{
  id: NavigationView;
  label: string;
  icon: typeof FolderInput;
  requiresProject?: boolean;
}> = [
  { id: "import", label: "Import Repository", icon: FolderInput },
  { id: "explorer", label: "Repository Explorer", icon: FolderTree, requiresProject: true },
  { id: "overview", label: "Analysis Overview", icon: Activity, requiresProject: true },
  { id: "graph", label: "Dependency Graph", icon: GitBranch, requiresProject: true },
  { id: "cycles", label: "Circular Dependencies", icon: RefreshCw, requiresProject: true },
  { id: "impact", label: "Change Impact", icon: Crosshair, requiresProject: true },
];

export function Sidebar({
  activeView,
  onSelectView,
  hasProject,
  health,
  healthError,
}: SidebarProps) {
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-zinc-200 bg-[#F4F4F3] select-none">
      {/* Brand Header */}
      <div className="flex h-11 items-center gap-2 border-b border-zinc-200 px-3.5">
        <Network className="h-4 w-4 text-blue-700" strokeWidth={1.8} />
        <span className="text-[13px] font-semibold tracking-tight text-zinc-900">
          Dependency Detective
        </span>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2 py-2.5" aria-label="Primary Navigation">
        <div className="mb-1.5 px-2 text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
          Workspace
        </div>
        <ul className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[12.5px] transition-colors ${
                    isActive
                      ? "bg-white font-medium text-zinc-900 shadow-2xs ring-1 ring-zinc-200"
                      : "text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon
                      className={`h-3.5 w-3.5 ${
                        isActive ? "text-blue-700" : "text-zinc-500"
                      }`}
                      strokeWidth={1.75}
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.requiresProject && !hasProject && (
                    <span className="font-mono text-[10px] text-zinc-400">—</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Engine Status Footer */}
      <div className="border-t border-zinc-200 px-3.5 py-2.5 text-[11px] text-zinc-600">
        <div className="flex items-center justify-between">
          <span className="font-medium text-zinc-700">Analysis Engine</span>
          {health ? (
            <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
              online
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-red-700">
              <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
              offline
            </span>
          )}
        </div>
        {health ? (
          <div className="mt-1 space-y-0.5 font-mono text-[10.5px] text-zinc-500">
            <div>Python {health.python_version}</div>
            <div>
              Node {health.node_available ? health.node_version : "unavailable"}
            </div>
          </div>
        ) : (
          <div className="mt-1 truncate font-mono text-[10.5px] text-red-600">
            {healthError ?? "Connecting..."}
          </div>
        )}
      </div>
    </aside>
  );
}
