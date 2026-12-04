import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize2, RotateCcw, Search, X } from "lucide-react";
import type {
  GraphHighlightState,
  RepositoryGraphResponse,
} from "../../types/api";
import { FileGraphNode, type FileNodeData } from "./FileGraphNode";
import { computeDeterministicLayout } from "./graphLayout";

type GraphFilterMode = "all" | "connected" | "cycles" | "neighborhood";

interface GraphViewProps {
  graph: RepositoryGraphResponse;
  selectedFileId: string | null;
  onSelectFile: (fileId: string | null) => void;
  highlightState: GraphHighlightState | null;
  onClearHighlight: () => void;
}

const NODE_TYPES: NodeTypes = {
  fileNode: FileGraphNode,
};

function GraphCanvas({
  graph,
  selectedFileId,
  onSelectFile,
  highlightState,
  onClearHighlight,
}: GraphViewProps) {
  const { fitView } = useReactFlow();
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<GraphFilterMode>("all");
  const [layoutVersion, setLayoutVersion] = useState(0);

  // Determine connected neighbor set for the selected node
  const selectedNeighborIds = useMemo(() => {
    const neighbors = new Set<string>();
    if (!selectedFileId) return neighbors;
    neighbors.add(selectedFileId);
    for (const e of graph.edges) {
      if (e.source === selectedFileId) neighbors.add(e.target);
      if (e.target === selectedFileId) neighbors.add(e.source);
    }
    return neighbors;
  }, [graph.edges, selectedFileId]);

  const filteredGraph = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const visibleNodes = graph.nodes.filter((n) => {
      if (query && !n.path.toLowerCase().includes(query)) {
        return false;
      }
      if (filterMode === "connected") {
        return n.outgoing_count > 0 || n.dependent_count > 0;
      }
      if (filterMode === "cycles") {
        return n.in_cycle;
      }
      if (filterMode === "neighborhood" && selectedFileId) {
        return selectedNeighborIds.has(n.file_id);
      }
      return true;
    });

    const visibleIds = new Set(visibleNodes.map((n) => n.file_id));
    const visibleEdges = graph.edges.filter(
      (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
    );

    return { nodes: visibleNodes, edges: visibleEdges };
  }, [filterMode, graph.edges, graph.nodes, searchQuery, selectedFileId, selectedNeighborIds]);

  const basePositions = useMemo(
    () => computeDeterministicLayout(filteredGraph.nodes, filteredGraph.edges),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredGraph.nodes, filteredGraph.edges, layoutVersion]
  );

  const computedNodes: Node<FileNodeData>[] = useMemo(() => {
    const hasHighlight = highlightState !== null;
    const hasSelection = selectedFileId !== null;

    return filteredGraph.nodes.map((n) => {
      const isSelected = n.file_id === selectedFileId;
      const isConnectedToSelected =
        hasSelection && !isSelected && selectedNeighborIds.has(n.file_id);

      let impactRole: FileNodeData["impactRole"] = null;
      let isDimmed = false;

      if (hasHighlight) {
        if (highlightState.mode === "impact") {
          if (n.file_id === highlightState.targetFileId) {
            impactRole = "target";
          } else if (highlightState.directIds.has(n.file_id)) {
            impactRole = "direct";
          } else if (highlightState.indirectIds.has(n.file_id)) {
            impactRole = "indirect";
          } else {
            isDimmed = true;
          }
        } else if (highlightState.mode === "cycle") {
          if (highlightState.cycleFileIds.has(n.file_id)) {
            impactRole = "cycle";
          } else {
            isDimmed = true;
          }
        }
      } else if (hasSelection) {
        isDimmed = !selectedNeighborIds.has(n.file_id);
      }

      return {
        id: n.file_id,
        type: "fileNode",
        position: basePositions[n.file_id] ?? { x: 0, y: 0 },
        data: {
          fileId: n.file_id,
          label: n.name,
          path: n.path,
          directory: n.directory,
          extension: n.extension,
          outgoingCount: n.outgoing_count,
          dependentCount: n.dependent_count,
          inCycle: n.in_cycle,
          hasUnresolved: n.has_unresolved,
          hasParseError: n.has_parse_error,
          isSelected,
          isConnectedToSelected,
          isDimmed,
          impactRole,
        },
      };
    });
  }, [basePositions, filteredGraph.nodes, highlightState, selectedFileId, selectedNeighborIds]);

  const computedEdges: Edge[] = useMemo(() => {
    const hasHighlight = highlightState !== null;
    const hasSelection = selectedFileId !== null;

    return filteredGraph.edges.map((e) => {
      const touchesSelected =
        hasSelection && (e.source === selectedFileId || e.target === selectedFileId);
      const isCycleHighlighted =
        hasHighlight &&
        highlightState.mode === "cycle" &&
        highlightState.cycleFileIds.has(e.source) &&
        highlightState.cycleFileIds.has(e.target);
      const isImpactEdge =
        hasHighlight &&
        highlightState.mode === "impact" &&
        (highlightState.directIds.has(e.source) ||
          highlightState.indirectIds.has(e.source)) &&
        (e.target === highlightState.targetFileId ||
          highlightState.directIds.has(e.target) ||
          highlightState.indirectIds.has(e.target));

      let stroke = "#A1A1AA";
      let strokeWidth = 1.25;
      let opacity = 0.75;

      if (isCycleHighlighted) {
        stroke = "#DC2626";
        strokeWidth = 2;
        opacity = 1;
      } else if (isImpactEdge) {
        stroke = highlightState.directIds.has(e.source) && e.target === highlightState.targetFileId
          ? "#DC2626"
          : "#D97706";
        strokeWidth = 1.85;
        opacity = 1;
      } else if (touchesSelected) {
        stroke = "#2563EB";
        strokeWidth = 2;
        opacity = 1;
      } else if (e.is_cycle_edge && !hasHighlight && !hasSelection) {
        stroke = "#D97706";
        strokeWidth = 1.5;
        opacity = 0.9;
      } else if (hasHighlight || hasSelection) {
        opacity = 0.16;
      }

      return {
        id: e.id,
        source: e.source,
        target: e.target,
        type: "smoothstep",
        animated: isCycleHighlighted,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: stroke,
        },
        style: {
          stroke,
          strokeWidth,
          opacity,
        },
      };
    });
  }, [filteredGraph.edges, highlightState, selectedFileId]);

  const [nodes, setNodes, onNodesChange] = useNodesState(computedNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(computedEdges);

  useEffect(() => {
    setNodes(computedNodes);
  }, [computedNodes, setNodes]);

  useEffect(() => {
    setEdges(computedEdges);
  }, [computedEdges, setEdges]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fitView({ padding: 0.18, duration: 200 });
    }, 50);
    return () => clearTimeout(timer);
  }, [filterMode, layoutVersion, graph.project_id, fitView]);

  const handleResetGraph = useCallback(() => {
    setSearchQuery("");
    setFilterMode("all");
    onSelectFile(null);
    onClearHighlight();
    setLayoutVersion((v) => v + 1);
  }, [onClearHighlight, onSelectFile]);

  const handleFitView = useCallback(() => {
    void fitView({ padding: 0.18, duration: 250 });
  }, [fitView]);

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter files..."
              className="w-48 rounded border border-zinc-200 bg-white py-1 pr-2.5 pl-7 font-mono text-[11.5px] text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center rounded border border-zinc-200 bg-[#F8F8F7] p-0.5 text-[11.5px]">
            {(
              [
                { id: "all", label: "All" },
                { id: "connected", label: "Connected" },
                { id: "cycles", label: "In Cycles" },
                { id: "neighborhood", label: "Neighborhood" },
              ] as const
            ).map((opt) => {
              const disabled = opt.id === "neighborhood" && !selectedFileId;
              const active = filterMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setFilterMode(opt.id)}
                  className={`rounded px-2 py-0.5 font-medium transition-colors ${
                    active
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  } disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-zinc-500">
            {filteredGraph.nodes.length} nodes · {filteredGraph.edges.length} edges
          </span>

          <button
            type="button"
            onClick={handleFitView}
            className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <Maximize2 className="h-3 w-3" />
            <span>Fit</span>
          </button>

          <button
            type="button"
            onClick={handleResetGraph}
            className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Active Highlight Banner */}
      {highlightState && (
        <div className="flex items-center justify-between border-b border-zinc-200 bg-[#FAFAFA] px-4 py-1.5 text-[12px]">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-red-600" />
            <span className="font-medium text-zinc-800">{highlightState.label}</span>
          </div>
          <button
            type="button"
            onClick={onClearHighlight}
            className="inline-flex items-center gap-1 text-[11.5px] text-zinc-600 hover:text-zinc-900"
          >
            <X className="h-3.5 w-3.5" />
            <span>Clear highlight</span>
          </button>
        </div>
      )}

      {/* React Flow Canvas */}
      <div className="relative min-h-0 flex-1 bg-[#F8F8F7]">
        {filteredGraph.nodes.length === 0 ? (
          <div className="flex h-full items-center justify-center text-[12.5px] text-zinc-500">
            No files match the current graph filter.
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={(_event, node) => onSelectFile(node.id)}
            onPaneClick={() => onSelectFile(null)}
            minZoom={0.15}
            maxZoom={2}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#E4E4E7" gap={20} size={1} />
            <Controls showInteractive={false} />
            <MiniMap
              pannable
              zoomable
              nodeColor={(n) => {
                const d = n.data as FileNodeData;
                if (d.impactRole === "direct" || d.impactRole === "cycle") return "#DC2626";
                if (d.impactRole === "indirect" || d.inCycle) return "#D97706";
                if (d.isSelected || d.impactRole === "target") return "#2563EB";
                return "#D4D4D8";
              }}
              maskColor="rgba(248, 248, 247, 0.7)"
            />
          </ReactFlow>
        )}

        {/* Compact Legend */}
        <div className="pointer-events-none absolute bottom-3 left-14 flex items-center gap-4 rounded border border-zinc-200 bg-white/95 px-3 py-1.5 text-[11px] text-zinc-600 shadow-2xs">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-zinc-400 bg-white" />
            Normal
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-blue-600 bg-blue-50" />
            Selected
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-amber-500 bg-amber-50" />
            Cycle / Warning
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-red-500 bg-red-50" />
            Direct Impact
          </span>
        </div>
      </div>
    </div>
  );
}

export function GraphView(props: GraphViewProps) {
  return (
    <ReactFlowProvider>
      <GraphCanvas {...props} />
    </ReactFlowProvider>
  );
}
