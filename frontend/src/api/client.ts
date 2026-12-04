import type {
  FileDetailResponse,
  HealthResponse,
  ImpactAction,
  ImpactAnalysisResponse,
  RepositoryCyclesResponse,
  RepositoryFilesResponse,
  RepositoryGraphResponse,
  RepositoryImportResponse,
  RepositoryOverviewResponse,
  RepositoryTreeResponse,
} from "../types/api";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function parseErrorResponse(response: Response): Promise<never> {
  let detail = `Request failed (${response.status})`;
  try {
    const data = (await response.json()) as { detail?: string };
    if (data.detail) {
      detail = data.detail;
    }
  } catch {
    // Ignore JSON parse failure on error body
  }
  throw new ApiError(detail, response.status);
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    await parseErrorResponse(response);
  }

  return (await response.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export async function uploadRepositoryZip(
  file: File
): Promise<RepositoryImportResponse> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${API_BASE}/repository/upload`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    await parseErrorResponse(response);
  }
  return (await response.json()) as RepositoryImportResponse;
}

export function importGitHubRepository(
  url: string
): Promise<RepositoryImportResponse> {
  return requestJson<RepositoryImportResponse>("/repository/github", {
    method: "POST",
    body: JSON.stringify({ url }),
  });
}

export function fetchRepositoryOverview(
  projectId: string
): Promise<RepositoryOverviewResponse> {
  return requestJson<RepositoryOverviewResponse>(
    `/repository/${encodeURIComponent(projectId)}/overview`
  );
}

export function fetchRepositoryFiles(
  projectId: string
): Promise<RepositoryFilesResponse> {
  return requestJson<RepositoryFilesResponse>(
    `/repository/${encodeURIComponent(projectId)}/files`
  );
}

export function fetchRepositoryTree(
  projectId: string
): Promise<RepositoryTreeResponse> {
  return requestJson<RepositoryTreeResponse>(
    `/repository/${encodeURIComponent(projectId)}/tree`
  );
}

export function fetchRepositoryGraph(
  projectId: string
): Promise<RepositoryGraphResponse> {
  return requestJson<RepositoryGraphResponse>(
    `/repository/${encodeURIComponent(projectId)}/graph`
  );
}

export function fetchFileDetail(
  projectId: string,
  fileId: string
): Promise<FileDetailResponse> {
  return requestJson<FileDetailResponse>(
    `/repository/${encodeURIComponent(projectId)}/file/${encodeURIComponent(fileId)}`
  );
}

export function fetchChangeImpact(
  projectId: string,
  fileId: string,
  action: ImpactAction
): Promise<ImpactAnalysisResponse> {
  return requestJson<ImpactAnalysisResponse>(
    `/repository/${encodeURIComponent(projectId)}/impact/${encodeURIComponent(fileId)}?action=${encodeURIComponent(action)}`
  );
}

export function fetchRepositoryCycles(
  projectId: string
): Promise<RepositoryCyclesResponse> {
  return requestJson<RepositoryCyclesResponse>(
    `/repository/${encodeURIComponent(projectId)}/cycles`
  );
}

export function deleteRepositorySession(projectId: string): Promise<void> {
  return requestJson<void>(`/repository/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });
}
