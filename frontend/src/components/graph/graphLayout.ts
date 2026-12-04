import type { GraphEdgeItem, GraphNodeItem } from "../../types/api";

export interface NodePosition {
  x: number;
  y: number;
}

const NODE_WIDTH = 228;
const NODE_HEIGHT = 64;
const LAYER_GAP_X = 290;
const ROW_GAP_Y = 90;
const ISOLATED_COLS = 4;

/**
 * Deterministic layered graph layout that handles directed cycles and isolated nodes.
 * Uses DFS back-edge exclusion to compute DAG longest-path layers, then sorts nodes
 * within each layer by directory and path for clean visual grouping.
 */
export function computeDeterministicLayout(
  nodes: GraphNodeItem[],
  edges: GraphEdgeItem[]
): Record<string, NodePosition> {
  const positions: Record<string, NodePosition> = {};
  if (nodes.length === 0) return positions;

  const nodeMap = new Map<string, GraphNodeItem>();
  for (const n of nodes) {
    nodeMap.set(n.file_id, n);
  }

  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();

  for (const n of nodes) {
    adj.set(n.file_id, []);
    inDegree.set(n.file_id, 0);
    outDegree.set(n.file_id, 0);
  }

  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target) || e.source === e.target) {
      continue;
    }
    adj.get(e.source)!.push(e.target);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    outDegree.set(e.source, (outDegree.get(e.source) ?? 0) + 1);
  }

  const connectedNodes: GraphNodeItem[] = [];
  const isolatedNodes: GraphNodeItem[] = [];

  for (const n of nodes) {
    const hasEdges = (inDegree.get(n.file_id) ?? 0) > 0 || (outDegree.get(n.file_id) ?? 0) > 0;
    if (hasEdges) {
      connectedNodes.push(n);
    } else {
      isolatedNodes.push(n);
    }
  }

  // Break cycles deterministically using DFS state tracking to get an acyclic edge subset
  const visited = new Set<string>();
  const onStack = new Set<string>();
  const dagAdj = new Map<string, string[]>();
  const dagInDeg = new Map<string, number>();

  for (const n of connectedNodes) {
    dagAdj.set(n.file_id, []);
    dagInDeg.set(n.file_id, 0);
  }

  const sortedConnected = [...connectedNodes].sort((a, b) => a.path.localeCompare(b.path));

  function dfs(u: string) {
    visited.add(u);
    onStack.add(u);
    const neighbors = [...(adj.get(u) ?? [])].sort((a, b) =>
      (nodeMap.get(a)?.path ?? "").localeCompare(nodeMap.get(b)?.path ?? "")
    );
    for (const v of neighbors) {
      if (onStack.has(v)) {
        // Back-edge: skip for layer assignment so cycles don't loop infinitely
        continue;
      }
      dagAdj.get(u)!.push(v);
      dagInDeg.set(v, (dagInDeg.get(v) ?? 0) + 1);
      if (!visited.has(v)) {
        dfs(v);
      }
    }
    onStack.delete(u);
  }

  for (const n of sortedConnected) {
    if (!visited.has(n.file_id)) {
      dfs(n.file_id);
    }
  }

  // Longest-path topological layer assignment on the acyclic edge subset
  const layerOf = new Map<string, number>();
  const remainingIn = new Map<string, number>(dagInDeg);
  const queue: string[] = [];

  for (const n of sortedConnected) {
    if ((remainingIn.get(n.file_id) ?? 0) === 0) {
      layerOf.set(n.file_id, 0);
      queue.push(n.file_id);
    }
  }

  while (queue.length > 0) {
    const u = queue.shift()!;
    const uLayer = layerOf.get(u) ?? 0;
    for (const v of dagAdj.get(u) ?? []) {
      const candidateLayer = uLayer + 1;
      if (candidateLayer > (layerOf.get(v) ?? 0)) {
        layerOf.set(v, candidateLayer);
      }
      const nextIn = (remainingIn.get(v) ?? 1) - 1;
      remainingIn.set(v, nextIn);
      if (nextIn === 0) {
        queue.push(v);
      }
    }
  }

  // Group connected nodes by layer
  const layers = new Map<number, GraphNodeItem[]>();
  let maxLayer = 0;
  for (const n of sortedConnected) {
    const layer = layerOf.get(n.file_id) ?? 0;
    maxLayer = Math.max(maxLayer, layer);
    if (!layers.has(layer)) layers.set(layer, []);
    layers.get(layer)!.push(n);
  }

  let maxConnectedHeight = 0;
  const sortedLayerIndices = [...layers.keys()].sort((a, b) => a - b);

  for (const layerIdx of sortedLayerIndices) {
    const layerNodes = layers.get(layerIdx)!;
    layerNodes.sort((a, b) => a.path.localeCompare(b.path));
    const totalHeight = layerNodes.length * ROW_GAP_Y;
    maxConnectedHeight = Math.max(maxConnectedHeight, totalHeight);
  }

  for (const layerIdx of sortedLayerIndices) {
    const layerNodes = layers.get(layerIdx)!;
    const layerHeight = layerNodes.length * ROW_GAP_Y;
    const yOffset = (maxConnectedHeight - layerHeight) / 2;

    layerNodes.forEach((node, rowIdx) => {
      positions[node.file_id] = {
        x: layerIdx * LAYER_GAP_X + 40,
        y: yOffset + rowIdx * ROW_GAP_Y + 40,
      };
    });
  }

  // Place isolated files neatly in a compact grid below the connected graph
  const sortedIsolated = [...isolatedNodes].sort((a, b) => a.path.localeCompare(b.path));
  const isolatedStartY = connectedNodes.length > 0 ? maxConnectedHeight + 110 : 40;

  sortedIsolated.forEach((node, idx) => {
    const col = idx % ISOLATED_COLS;
    const row = Math.floor(idx / ISOLATED_COLS);
    positions[node.file_id] = {
      x: col * (NODE_WIDTH + 32) + 40,
      y: isolatedStartY + row * (NODE_HEIGHT + 24),
    };
  });

  return positions;
}
