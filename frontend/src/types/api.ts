export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  timestamp: string;
  python_version: string;
  node_available: boolean;
  node_version: string | null;
  active_sessions: number;
  supported_languages: string[];
}

export type NavigationView =
  | "import"
  | "explorer"
  | "overview"
  | "graph"
  | "cycles"
  | "impact";

export interface LogEntry {
  id: string;
  timestamp: string;
  level: "info" | "warn" | "error";
  message: string;
}

export interface BackendLogEntry {
  timestamp: string;
  level: "info" | "warn" | "error";
  message: string;
}

export interface RepositoryImportResponse {
  project_id: string;
  name: string;
  source_type: "github" | "zip";
  source_label: string;
  import_timestamp: string;
  status: string;
  total_files_scanned: number;
  analyzed_file_count: number;
  ignored_file_count: number;
  js_file_count: number;
  jsx_file_count: number;
  ts_file_count: number;
  tsx_file_count: number;
  total_size_bytes: number;
  supported_source_size_bytes: number;
  internal_dependency_count: number;
  resolved_alias_count: number;
  external_import_count: number;
  asset_dependency_count: number;
  unresolved_import_count: number;
  circular_dependency_count: number;
  logs: BackendLogEntry[];
}

export interface FileEntry {
  file_id: string;
  name: string;
  path: string;
  extension: string;
  size_bytes: number;
  line_count: number;
  status: "analyzed" | "ignored";
  ignore_reason: string | null;
  has_dependencies: boolean;
  dependency_count: number;
  dependent_count: number;
  in_cycle: boolean;
  has_unresolved: boolean;
  parse_error: string | null;
}

export interface FileTreeNode {
  id: string;
  name: string;
  path: string;
  kind: "directory" | "file";
  status: "analyzed" | "ignored";
  ignore_reason: string | null;
  extension: string | null;
  size_bytes: number;
  line_count: number;
  file_id: string | null;
  has_dependencies: boolean;
  dependency_count: number;
  in_cycle: boolean;
  has_unresolved: boolean;
  children: FileTreeNode[];
}

export interface RepositoryTreeResponse {
  project_id: string;
  name: string;
  total_files_scanned: number;
  analyzed_file_count: number;
  ignored_file_count: number;
  tree: FileTreeNode[];
}

export interface RepositoryFilesResponse {
  project_id: string;
  name: string;
  total_files_scanned: number;
  analyzed_file_count: number;
  ignored_file_count: number;
  tree: FileTreeNode[];
  analyzed_files: FileEntry[];
  ignored_files: FileEntry[];
}

export interface ImportStatementInfo {
  module_specifier: string;
  dependency_type: string;
  specifiers: string[];
  is_type_only: boolean;
  line: number;
  category: "internal" | "external" | "asset";
  resolution_status: "resolved" | "unresolved" | "external" | "asset";
  resolution_method?: string | null;
  is_alias?: boolean;
  target_file_id: string | null;
  target_path: string | null;
  package_name: string | null;
  resolution_note: string | null;
}

export interface ExportSymbolInfo {
  name: string;
  kind: string;
  line: number;
}

export interface RelatedFileRef {
  file_id: string;
  name: string;
  path: string;
  depth: number;
  dependency_types: string[];
}

export interface FileDetailResponse {
  project_id: string;
  file_id: string;
  name: string;
  path: string;
  extension: string;
  size_bytes: number;
  line_count: number;
  outgoing_count: number;
  dependent_count: number;
  transitive_dependency_count: number;
  transitive_dependent_count: number;
  in_cycle: boolean;
  has_unresolved: boolean;
  parse_error: string | null;
  direct_dependencies: RelatedFileRef[];
  reverse_dependencies: RelatedFileRef[];
  transitive_dependencies: RelatedFileRef[];
  import_statements: ImportStatementInfo[];
  exports: ExportSymbolInfo[];
}

export interface GraphNodeItem {
  file_id: string;
  name: string;
  path: string;
  directory: string;
  extension: string;
  outgoing_count: number;
  dependent_count: number;
  in_cycle: boolean;
  has_unresolved: boolean;
  has_parse_error: boolean;
  external_import_count: number;
}

export interface GraphEdgeItem {
  id: string;
  source: string;
  target: string;
  dependency_types: string[];
  specifiers: string[];
  statement_count: number;
  is_cycle_edge: boolean;
}

export interface RepositoryGraphResponse {
  project_id: string;
  name: string;
  node_count: number;
  edge_count: number;
  nodes: GraphNodeItem[];
  edges: GraphEdgeItem[];
}

export interface ConnectedFileMetric {
  file_id: string;
  name: string;
  path: string;
  outgoing_count: number;
  dependent_count: number;
  total_connections: number;
  in_cycle: boolean;
}

export interface ExternalPackageMetric {
  package_name: string;
  import_count: number;
  importing_file_count: number;
}

export interface AssetDependencyRecord {
  source_file_id: string;
  source_path: string;
  module_specifier: string;
  target_path: string;
  asset_type: string;
  line: number;
}

export interface UnresolvedImportRecord {
  source_file_id: string;
  source_path: string;
  module_specifier: string;
  dependency_type: string;
  line: number;
  resolution_note: string | null;
}

export interface RepositoryOverviewResponse {
  project_id: string;
  name: string;
  source_type: "github" | "zip";
  source_label: string;
  import_timestamp: string;
  status: string;
  total_files_scanned: number;
  analyzed_file_count: number;
  ignored_file_count: number;
  js_file_count: number;
  jsx_file_count: number;
  ts_file_count: number;
  tsx_file_count: number;
  total_size_bytes: number;
  supported_source_size_bytes: number;
  internal_dependency_edges: number;
  internal_import_statements: number;
  resolved_alias_count: number;
  external_import_count: number;
  unique_external_package_count: number;
  asset_dependency_count: number;
  unresolved_import_count: number;
  circular_dependency_count: number;
  files_in_cycles_count: number;
  parse_error_count: number;
  most_connected_files: ConnectedFileMetric[];
  top_external_packages: ExternalPackageMetric[];
  asset_dependencies: AssetDependencyRecord[];
  unresolved_imports: UnresolvedImportRecord[];
  logs: BackendLogEntry[];
}

export interface CycleFileRef {
  file_id: string;
  name: string;
  path: string;
}

export interface DependencyCycleItem {
  cycle_id: string;
  length: number;
  files: CycleFileRef[];
  cycle_path: string[];
}

export interface RepositoryCyclesResponse {
  project_id: string;
  name: string;
  circular_dependency_count: number;
  files_in_cycles_count: number;
  cycles: DependencyCycleItem[];
  truncated: boolean;
}

export type ImpactAction = "modify" | "remove" | "rename";

export interface ImpactChain {
  file_ids: string[];
  paths: string[];
}

export interface ImpactedFileItem {
  file_id: string;
  name: string;
  path: string;
  impact_level: "direct" | "indirect";
  distance: number;
  dependency_types: string[];
  chains: ImpactChain[];
}

export interface ImpactAnalysisResponse {
  project_id: string;
  target_file_id: string;
  target_name: string;
  target_path: string;
  action: ImpactAction;
  action_summary: string;
  disclaimer: string;
  total_potentially_affected: number;
  direct_impact_count: number;
  indirect_impact_count: number;
  direct_affected: ImpactedFileItem[];
  indirect_affected: ImpactedFileItem[];
  affected_file_ids: string[];
}

export interface GraphHighlightState {
  mode: "impact" | "cycle";
  label: string;
  targetFileId?: string;
  directIds: Set<string>;
  indirectIds: Set<string>;
  cycleFileIds: Set<string>;
}
