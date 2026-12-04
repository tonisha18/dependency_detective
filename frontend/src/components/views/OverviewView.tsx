import { AlertTriangle, Crosshair, GitBranch, RefreshCw } from "lucide-react";
import type { NavigationView, RepositoryOverviewResponse } from "../../types/api";
import { formatBytes } from "../../utils/format";

interface OverviewViewProps {
  overview: RepositoryOverviewResponse;
  onSelectFile: (fileId: string) => void;
  onNavigate: (view: NavigationView) => void;
  onRunImpactForFile: (fileId: string) => void;
}

export function OverviewView({
  overview,
  onSelectFile,
  onNavigate,
  onRunImpactForFile,
}: OverviewViewProps) {
  const stats = [
    {
      label: "Total Files",
      value: overview.total_files_scanned,
      sub: `${overview.ignored_file_count} ignored`,
    },
    {
      label: "Supported Source",
      value: overview.analyzed_file_count,
      sub: formatBytes(overview.supported_source_size_bytes),
    },
    {
      label: "Internal Edges",
      value: overview.internal_dependency_edges,
      sub: `${overview.resolved_alias_count} alias resolved`,
    },
    {
      label: "Asset / Unresolved",
      value: overview.unresolved_import_count,
      sub: `${overview.asset_dependency_count} asset(s) · ${overview.parse_error_count} err`,
      warn: overview.unresolved_import_count > 0 || overview.parse_error_count > 0,
    },
    {
      label: "Circular Dependencies",
      value: overview.circular_dependency_count,
      sub: `${overview.files_in_cycles_count} files in cycles`,
      warn: overview.circular_dependency_count > 0,
    },
  ];

  const extensionBreakdown = [
    { ext: ".js", label: "JavaScript", count: overview.js_file_count },
    { ext: ".jsx", label: "JSX", count: overview.jsx_file_count },
    { ext: ".ts", label: "TypeScript", count: overview.ts_file_count },
    { ext: ".tsx", label: "TSX", count: overview.tsx_file_count },
  ];

  return (
    <div className="mx-auto max-w-5xl px-8 py-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4">
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight text-zinc-900">
            Analysis Overview
          </h1>
          <p className="mt-0.5 font-mono text-[11.5px] text-zinc-500">
            {overview.source_type.toUpperCase()} · {overview.source_label}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate("graph")}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-3 py-1.5 text-[12px] font-medium text-zinc-800 hover:bg-zinc-50"
          >
            <GitBranch className="h-3.5 w-3.5 text-blue-700" />
            <span>Open Dependency Graph</span>
          </button>
          {overview.circular_dependency_count > 0 && (
            <button
              type="button"
              onClick={() => onNavigate("cycles")}
              className="inline-flex items-center gap-1.5 rounded border border-amber-300 bg-amber-50/70 px-3 py-1.5 text-[12px] font-medium text-amber-900 hover:bg-amber-50"
            >
              <RefreshCw className="h-3.5 w-3.5 text-amber-700" />
              <span>Inspect Cycles</span>
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Metric Strip (hairline divided, no heavy boxes) */}
      <div className="grid grid-cols-2 divide-y divide-zinc-200 border-b border-zinc-200 sm:grid-cols-5 sm:divide-x sm:divide-y-0">
        {stats.map((stat) => (
          <div key={stat.label} className="px-4 py-4 first:pl-0 last:pr-0">
            <div className="text-[11px] font-medium text-zinc-500">{stat.label}</div>
            <div
              className={`mt-1 font-mono text-[22px] font-semibold tracking-tight ${
                stat.warn ? "text-amber-700" : "text-zinc-900"
              }`}
            >
              {stat.value}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
              {stat.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Supported Language Breakdown */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 py-3 text-[12px]">
        <div className="flex flex-wrap items-center gap-6">
          {extensionBreakdown.map((item) => (
            <div key={item.ext} className="flex items-center gap-2">
              <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-700">
                {item.ext}
              </span>
              <span className="text-zinc-500">{item.label}:</span>
              <span className="font-mono font-semibold text-zinc-900">{item.count}</span>
            </div>
          ))}
        </div>
        <div className="font-mono text-[11px] text-zinc-500">
          {formatBytes(overview.total_size_bytes)} total ·{" "}
          {overview.external_import_count} external import(s) ({overview.unique_external_package_count} pkg) ·{" "}
          {overview.asset_dependency_count} asset(s)
        </div>
      </div>

      {/* Most Connected Files */}
      <section className="border-b border-zinc-200 py-6">
        <div className="flex items-center justify-between">
          <h2 className="text-[13.5px] font-semibold text-zinc-900">
            Most Connected Files
          </h2>
          <span className="font-mono text-[11px] text-zinc-500">
            Sorted by total internal connections
          </span>
        </div>

        {overview.most_connected_files.length === 0 ? (
          <p className="mt-3 text-[12.5px] text-zinc-500">
            No internal file-to-file dependencies were detected.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-zinc-200 text-[11px] font-medium text-zinc-500">
                  <th className="py-2 pr-4">File Path</th>
                  <th className="px-3 py-2 text-right">Dependents (In)</th>
                  <th className="px-3 py-2 text-right">Imports (Out)</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="py-2 pl-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {overview.most_connected_files.map((item) => (
                  <tr key={item.file_id} className="hover:bg-zinc-50/80">
                    <td className="py-2 pr-4">
                      <button
                        type="button"
                        onClick={() => onSelectFile(item.file_id)}
                        className="flex items-center gap-2 text-left font-mono text-zinc-900 hover:text-blue-700"
                      >
                        <span>{item.path}</span>
                        {item.in_cycle && (
                          <span className="rounded bg-amber-50 px-1.5 py-0.2 text-[10px] text-amber-800">
                            cycle
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-zinc-700">
                      {item.dependent_count}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-zinc-700">
                      {item.outgoing_count}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-medium text-zinc-900">
                      {item.total_connections}
                    </td>
                    <td className="py-2 pl-4 text-right">
                      <button
                        type="button"
                        onClick={() => onRunImpactForFile(item.file_id)}
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium text-blue-700 hover:underline"
                      >
                        <Crosshair className="h-3 w-3" />
                        <span>What Breaks If...?</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Two-Column Breakdown: External Packages & Unresolved Imports */}
      <div className="grid grid-cols-1 gap-8 py-6 lg:grid-cols-2">
        <section>
          <h2 className="text-[13.5px] font-semibold text-zinc-900">
            External Package Dependencies
          </h2>
          {overview.top_external_packages.length === 0 ? (
            <p className="mt-2.5 text-[12px] text-zinc-500">
              No external package imports detected.
            </p>
          ) : (
            <table className="mt-3 w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-zinc-200 text-[11px] font-medium text-zinc-500">
                  <th className="py-1.5 pr-3">Package</th>
                  <th className="px-2 py-1.5 text-right">Files</th>
                  <th className="py-1.5 pl-2 text-right">Imports</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {overview.top_external_packages.map((pkg) => (
                  <tr key={pkg.package_name}>
                    <td className="py-1.5 pr-3 font-mono text-zinc-800">
                      {pkg.package_name}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono text-zinc-600">
                      {pkg.importing_file_count}
                    </td>
                    <td className="py-1.5 pl-2 text-right font-mono text-zinc-800">
                      {pkg.import_count}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section>
          <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold text-zinc-900">
            {overview.unresolved_imports.length > 0 && (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
            )}
            <span>Unresolved Imports</span>
          </h2>
          {overview.unresolved_imports.length === 0 ? (
            <p className="mt-2.5 text-[12px] text-zinc-500">
              All relative and configured internal imports resolved cleanly.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-zinc-100 text-[12px]">
              {overview.unresolved_imports.map((item, idx) => (
                <li key={`${item.source_file_id}-${item.line}-${idx}`} className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectFile(item.source_file_id)}
                      className="truncate font-mono text-zinc-900 hover:text-blue-700"
                    >
                      {item.source_path}:{item.line}
                    </button>
                    <span className="shrink-0 font-mono text-[11px] text-amber-800">
                      {item.module_specifier}
                    </span>
                  </div>
                  {item.resolution_note && (
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {item.resolution_note}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Non-Code Asset Dependencies */}
      {overview.asset_dependencies.length > 0 && (
        <section className="border-t border-zinc-200 py-6">
          <div className="flex items-center justify-between">
            <h2 className="text-[13.5px] font-semibold text-zinc-900">
              Non-Code Asset Dependencies
            </h2>
            <span className="font-mono text-[11px] text-zinc-500">
              {overview.asset_dependency_count} asset import(s)
            </span>
          </div>
          <ul className="mt-3 divide-y divide-zinc-100 text-[12px]">
            {overview.asset_dependencies.map((asset, idx) => (
              <li
                key={`${asset.source_file_id}-${asset.line}-${idx}`}
                className="flex items-center justify-between gap-4 py-2"
              >
                <button
                  type="button"
                  onClick={() => onSelectFile(asset.source_file_id)}
                  className="truncate font-mono text-zinc-900 hover:text-blue-700"
                >
                  {asset.source_path}:{asset.line}
                </button>
                <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
                  <span className="text-zinc-600">{asset.target_path}</span>
                  <span className="rounded bg-zinc-100 px-1.5 py-0.2 text-[10px] text-zinc-600">
                    {asset.asset_type}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
