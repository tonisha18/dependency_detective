import { useCallback, useEffect, useState } from "react";
import {
  deleteRepositorySession,
  fetchFileDetail,
  fetchHealth,
  fetchRepositoryCycles,
  fetchRepositoryFiles,
  fetchRepositoryGraph,
  fetchRepositoryOverview,
} from "./api/client";
import { GraphView } from "./components/graph/GraphView";
import { AppShell } from "./components/layout/AppShell";
import { CyclesView } from "./components/views/CyclesView";
import { EmptyProjectView } from "./components/views/EmptyProjectView";
import { ExplorerView } from "./components/views/ExplorerView";
import { ImpactView } from "./components/views/ImpactView";
import { OverviewView } from "./components/views/OverviewView";
import { WelcomeImportView } from "./components/views/WelcomeImportView";
import type {
  DependencyCycleItem,
  FileDetailResponse,
  GraphHighlightState,
  HealthResponse,
  ImpactAnalysisResponse,
  LogEntry,
  NavigationView,
  RepositoryCyclesResponse,
  RepositoryFilesResponse,
  RepositoryGraphResponse,
  RepositoryImportResponse,
  RepositoryOverviewResponse,
} from "./types/api";

function formatClock(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function App() {
  const [activeView, setActiveView] = useState<NavigationView>("import");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  // Active repository session state
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState<string | null>(null);
  const [analysisStatus, setAnalysisStatus] = useState<string>("Engine ready");
  const [overview, setOverview] = useState<RepositoryOverviewResponse | null>(null);
  const [filesData, setFilesData] = useState<RepositoryFilesResponse | null>(null);
  const [graphData, setGraphData] = useState<RepositoryGraphResponse | null>(null);
  const [cyclesData, setCyclesData] = useState<RepositoryCyclesResponse | null>(null);

  // Selected file & detail panel state
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [fileDetail, setFileDetail] = useState<FileDetailResponse | null>(null);
  const [isLoadingFileDetail, setIsLoadingFileDetail] = useState(false);

  // Graph highlight state (from Impact or Cycles view)
  const [graphHighlight, setGraphHighlight] = useState<GraphHighlightState | null>(null);

  const appendLog = useCallback(
    (level: LogEntry["level"], message: string, timestampIso?: string) => {
      setLogs((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: formatClock(timestampIso),
          level,
          message,
        },
      ]);
    },
    []
  );

  const checkBackendHealth = useCallback(async () => {
    setIsCheckingHealth(true);
    try {
      const data = await fetchHealth();
      setHealth(data);
      setHealthError(null);
      appendLog(
        "info",
        `Backend connected (${data.service} v${data.version}, Python ${data.python_version}, Node ${data.node_available ? data.node_version : "unavailable"})`
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to reach backend API";
      setHealth(null);
      setHealthError(message);
      appendLog("error", `Backend health check failed: ${message}`);
    } finally {
      setIsCheckingHealth(false);
    }
  }, [appendLog]);

  useEffect(() => {
    void checkBackendHealth();
  }, [checkBackendHealth]);

  // Fetch file detail whenever selectedFileId changes
  useEffect(() => {
    if (!projectId || !selectedFileId) {
      setFileDetail(null);
      return;
    }

    let cancelled = false;
    setIsLoadingFileDetail(true);

    fetchFileDetail(projectId, selectedFileId)
      .then((detail) => {
        if (!cancelled) {
          setFileDetail(detail);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : "Failed to fetch file details";
          appendLog("error", msg);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingFileDetail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, selectedFileId, appendLog]);

  const handleImportSuccess = useCallback(
    async (importResult: RepositoryImportResponse) => {
      const previousProjectId = projectId;

      setProjectId(importResult.project_id);
      setProjectName(importResult.name);
      setSelectedFileId(null);
      setFileDetail(null);
      setGraphHighlight(null);
      setAnalysisStatus(
        `${importResult.analyzed_file_count} files · ${importResult.internal_dependency_count} edges`
      );

      for (const entry of importResult.logs) {
        appendLog(entry.level, entry.message, entry.timestamp);
      }

      const [nextOverview, nextFiles, nextGraph, nextCycles] = await Promise.all([
        fetchRepositoryOverview(importResult.project_id),
        fetchRepositoryFiles(importResult.project_id),
        fetchRepositoryGraph(importResult.project_id),
        fetchRepositoryCycles(importResult.project_id),
      ]);

      setOverview(nextOverview);
      setFilesData(nextFiles);
      setGraphData(nextGraph);
      setCyclesData(nextCycles);
      setActiveView("overview");

      // Clean up prior backend session if replacing an active repository
      if (previousProjectId && previousProjectId !== importResult.project_id) {
        void deleteRepositorySession(previousProjectId).catch(() => {});
      }
      void checkBackendHealth();
    },
    [appendLog, checkBackendHealth, projectId]
  );

  const handleCloseRepository = useCallback(async () => {
    const idToDelete = projectId;
    const nameToLog = projectName;
    setProjectId(null);
    setProjectName(null);
    setOverview(null);
    setFilesData(null);
    setGraphData(null);
    setCyclesData(null);
    setSelectedFileId(null);
    setFileDetail(null);
    setGraphHighlight(null);
    setAnalysisStatus("Engine ready");
    setActiveView("import");

    if (idToDelete) {
      try {
        await deleteRepositorySession(idToDelete);
        appendLog("info", `Closed repository session '${nameToLog ?? idToDelete}' and cleaned temporary workspace.`);
      } catch {
        // Ignore if session already expired
      }
      void checkBackendHealth();
    }
  }, [appendLog, checkBackendHealth, projectId, projectName]);

  const handleSelectFile = useCallback((fileId: string | null) => {
    setSelectedFileId(fileId);
  }, []);

  const handleRunImpactForFile = useCallback((fileId: string) => {
    setSelectedFileId(fileId);
    setActiveView("impact");
  }, []);

  const handleLocateOnGraph = useCallback((fileId: string) => {
    setSelectedFileId(fileId);
    setGraphHighlight(null);
    setActiveView("graph");
  }, []);

  const handleHighlightImpactOnGraph = useCallback((impact: ImpactAnalysisResponse) => {
    setSelectedFileId(impact.target_file_id);
    setGraphHighlight({
      mode: "impact",
      label: `Impact (${impact.action}): ${impact.target_path} — ${impact.direct_impact_count} direct, ${impact.indirect_impact_count} indirect`,
      targetFileId: impact.target_file_id,
      directIds: new Set(impact.direct_affected.map((item) => item.file_id)),
      indirectIds: new Set(impact.indirect_affected.map((item) => item.file_id)),
      cycleFileIds: new Set(),
    });
    setActiveView("graph");
  }, []);

  const handleHighlightCycleOnGraph = useCallback((cycle: DependencyCycleItem) => {
    const firstFile = cycle.files[0]?.file_id ?? null;
    if (firstFile) {
      setSelectedFileId(firstFile);
    }
    setGraphHighlight({
      mode: "cycle",
      label: `${cycle.cycle_id} (${cycle.length} modules): ${cycle.cycle_path.join(" -> ")}`,
      directIds: new Set(),
      indirectIds: new Set(),
      cycleFileIds: new Set(cycle.files.map((f) => f.file_id)),
    });
    setActiveView("graph");
  }, []);

  const renderMainView = () => {
    switch (activeView) {
      case "import":
        return (
          <WelcomeImportView
            health={health}
            activeRepoName={projectName}
            onImportSuccess={handleImportSuccess}
            onLog={appendLog}
          />
        );
      case "explorer":
        return filesData ? (
          <ExplorerView
            filesData={filesData}
            selectedFileId={selectedFileId}
            onSelectFile={(fid) => handleSelectFile(fid)}
          />
        ) : (
          <EmptyProjectView
            title="Repository Explorer"
            description="No repository loaded. Import a public GitHub repository or ZIP archive to browse analyzed source files and ignored paths."
            onGoToImport={() => setActiveView("import")}
          />
        );
      case "overview":
        return overview ? (
          <OverviewView
            overview={overview}
            onSelectFile={(fid) => handleSelectFile(fid)}
            onNavigate={setActiveView}
            onRunImpactForFile={handleRunImpactForFile}
          />
        ) : (
          <EmptyProjectView
            title="Analysis Overview"
            description="No repository loaded. Import a codebase to compute file counts, internal dependencies, external packages, and unresolved imports."
            onGoToImport={() => setActiveView("import")}
          />
        );
      case "graph":
        return graphData ? (
          <GraphView
            graph={graphData}
            selectedFileId={selectedFileId}
            onSelectFile={handleSelectFile}
            highlightState={graphHighlight}
            onClearHighlight={() => setGraphHighlight(null)}
          />
        ) : (
          <EmptyProjectView
            title="Dependency Graph"
            description="No repository loaded. Import a codebase to visualize file-to-file module dependencies using React Flow."
            onGoToImport={() => setActiveView("import")}
          />
        );
      case "cycles":
        return cyclesData ? (
          <CyclesView
            cyclesData={cyclesData}
            onSelectFile={(fid) => handleSelectFile(fid)}
            onHighlightCycleOnGraph={handleHighlightCycleOnGraph}
          />
        ) : (
          <EmptyProjectView
            title="Circular Dependency Report"
            description="No repository loaded. Import a codebase to detect directed cycles across internal modules."
            onGoToImport={() => setActiveView("import")}
          />
        );
      case "impact":
        return projectId && filesData ? (
          <ImpactView
            projectId={projectId}
            analyzedFiles={filesData.analyzed_files}
            selectedFileId={selectedFileId}
            onSelectFile={(fid) => handleSelectFile(fid)}
            onHighlightImpactOnGraph={handleHighlightImpactOnGraph}
            onLog={appendLog}
          />
        ) : (
          <EmptyProjectView
            title="What Breaks If...? — Change Impact Analysis"
            description="No repository loaded. Import a codebase and select a file to inspect direct and transitive reverse dependents."
            onGoToImport={() => setActiveView("import")}
          />
        );
    }
  };

  return (
    <AppShell
      activeView={activeView}
      onSelectView={setActiveView}
      repositoryName={projectName}
      analysisStatus={
        health ? analysisStatus : "Backend disconnected"
      }
      fileDetail={fileDetail}
      isLoadingFileDetail={isLoadingFileDetail}
      onSelectFile={(fid) => handleSelectFile(fid)}
      onAnalyzeImpact={handleRunImpactForFile}
      onLocateOnGraph={handleLocateOnGraph}
      health={health}
      healthError={healthError}
      isCheckingHealth={isCheckingHealth}
      onRefreshHealth={() => void checkBackendHealth()}
      onCloseRepository={() => void handleCloseRepository()}
      logs={logs}
    >
      {renderMainView()}
    </AppShell>
  );
}

export default App;
