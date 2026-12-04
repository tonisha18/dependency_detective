import { Handle, Position, type NodeProps } from "@xyflow/react";

export interface FileNodeData extends Record<string, unknown> {
  fileId: string;
  label: string;
  path: string;
  directory: string;
  extension: string;
  outgoingCount: number;
  dependentCount: number;
  inCycle: boolean;
  hasUnresolved: boolean;
  hasParseError: boolean;
  isSelected: boolean;
  isConnectedToSelected: boolean;
  isDimmed: boolean;
  impactRole: "target" | "direct" | "indirect" | "cycle" | null;
}

export function FileGraphNode({ data }: NodeProps) {
  const nodeData = data as FileNodeData;

  let containerClass = "border-zinc-300 bg-white text-zinc-900";
  let leftAccentClass = "bg-transparent";
  let badge: { text: string; cls: string } | null = null;

  if (nodeData.impactRole === "target") {
    containerClass = "border-blue-700 bg-blue-50/70 text-zinc-900 ring-2 ring-blue-600/20";
    leftAccentClass = "bg-blue-700";
    badge = { text: "target", cls: "bg-blue-100 text-blue-800" };
  } else if (nodeData.impactRole === "direct") {
    containerClass = "border-red-500 bg-red-50/60 text-zinc-900";
    leftAccentClass = "bg-red-600";
    badge = { text: "direct impact", cls: "bg-red-100 text-red-800" };
  } else if (nodeData.impactRole === "indirect") {
    containerClass = "border-amber-500 bg-amber-50/50 text-zinc-900";
    leftAccentClass = "bg-amber-500";
    badge = { text: "indirect impact", cls: "bg-amber-100 text-amber-800" };
  } else if (nodeData.impactRole === "cycle") {
    containerClass = "border-red-500 bg-red-50/40 text-zinc-900";
    leftAccentClass = "bg-red-600";
    badge = { text: "cycle", cls: "bg-red-100 text-red-800" };
  } else if (nodeData.isSelected) {
    containerClass = "border-blue-600 bg-blue-50/50 text-zinc-900 ring-2 ring-blue-600/20";
    leftAccentClass = "bg-blue-600";
  } else if (nodeData.inCycle) {
    containerClass = "border-amber-400 bg-white text-zinc-900";
    leftAccentClass = "bg-amber-500";
    badge = { text: "cycle", cls: "bg-amber-50 text-amber-800 border border-amber-200" };
  } else if (nodeData.hasUnresolved || nodeData.hasParseError) {
    containerClass = "border-amber-300 bg-white text-zinc-900";
    leftAccentClass = "bg-amber-400";
    badge = {
      text: nodeData.hasParseError ? "syntax err" : "unresolved",
      cls: "bg-amber-50 text-amber-800 border border-amber-200",
    };
  } else if (nodeData.isConnectedToSelected) {
    containerClass = "border-blue-400 bg-white text-zinc-900";
    leftAccentClass = "bg-blue-400";
  }

  return (
    <div
      className={`relative w-[224px] overflow-hidden rounded border shadow-2xs transition-opacity ${containerClass} ${
        nodeData.isDimmed ? "opacity-30" : "opacity-100"
      }`}
    >
      <div className={`absolute inset-y-0 left-0 w-1 ${leftAccentClass}`} />

      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-zinc-400 !bg-white"
      />

      <div className="px-3 py-2 pl-3.5">
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate font-mono text-[11.5px] font-medium text-zinc-900">
            {nodeData.label}
          </span>
          {badge && (
            <span
              className={`shrink-0 rounded px-1 py-0.2 font-mono text-[9.5px] font-medium ${badge.cls}`}
            >
              {badge.text}
            </span>
          )}
        </div>

        <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-500" title={nodeData.path}>
          {nodeData.directory === "." ? "./" : nodeData.directory}
        </div>

        <div className="mt-1.5 flex items-center gap-3 font-mono text-[10px] text-zinc-500">
          <span>in: {nodeData.dependentCount}</span>
          <span>out: {nodeData.outgoingCount}</span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-zinc-400 !bg-white"
      />
    </div>
  );
}
