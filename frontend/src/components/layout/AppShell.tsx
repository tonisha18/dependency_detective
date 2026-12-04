import { useState, type ReactNode } from "react";
import type {
  FileDetailResponse,
  HealthResponse,
  LogEntry,
  NavigationView,
} from "../../types/api";
import { BottomLogPanel } from "./BottomLogPanel";
import { RightPanel } from "./RightPanel";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

interface AppShellProps {
  activeView: NavigationView;
  onSelectView: (view: NavigationView) => void;
  repositoryName: string | null;
  analysisStatus: string;
  fileDetail: FileDetailResponse | null;
  isLoadingFileDetail: boolean;
  onSelectFile: (fileId: string) => void;
  onAnalyzeImpact: (fileId: string) => void;
  onLocateOnGraph: (fileId: string) => void;
  health: HealthResponse | null;
  healthError: string | null;
  isCheckingHealth: boolean;
  onRefreshHealth: () => void;
  onCloseRepository?: () => void;
  logs: LogEntry[];
  children: ReactNode;
}

export function AppShell({
  activeView,
  onSelectView,
  repositoryName,
  analysisStatus,
  fileDetail,
  isLoadingFileDetail,
  onSelectFile,
  onAnalyzeImpact,
  onLocateOnGraph,
  health,
  healthError,
  isCheckingHealth,
  onRefreshHealth,
  onCloseRepository,
  logs,
  children,
}: AppShellProps) {
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);
  const [isLogExpanded, setIsLogExpanded] = useState(true);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F8F8F7] text-zinc-900">
      <Sidebar
        activeView={activeView}
        onSelectView={onSelectView}
        hasProject={Boolean(repositoryName)}
        health={health}
        healthError={healthError}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          repositoryName={repositoryName}
          analysisStatus={analysisStatus}
          health={health}
          isCheckingHealth={isCheckingHealth}
          onRefreshHealth={onRefreshHealth}
          onCloseRepository={onCloseRepository}
          isRightPanelOpen={isRightPanelOpen}
          onToggleRightPanel={() => setIsRightPanelOpen((prev) => !prev)}
        />

        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-y-auto bg-white">{children}</main>
          {isRightPanelOpen && (
            <RightPanel
              fileDetail={fileDetail}
              isLoading={isLoadingFileDetail}
              onSelectFile={onSelectFile}
              onAnalyzeImpact={onAnalyzeImpact}
              onLocateOnGraph={onLocateOnGraph}
            />
          )}
        </div>

        <BottomLogPanel
          logs={logs}
          isExpanded={isLogExpanded}
          onToggleExpand={() => setIsLogExpanded((prev) => !prev)}
        />
      </div>
    </div>
  );
}
