import { useState } from "react";
import { AlertCircle, Archive, FolderGit2, Loader2, Upload } from "lucide-react";
import { ApiError, importGitHubRepository, uploadRepositoryZip } from "../../api/client";
import type { HealthResponse, RepositoryImportResponse } from "../../types/api";
import { formatBytes } from "../../utils/format";

interface WelcomeImportViewProps {
  health: HealthResponse | null;
  activeRepoName: string | null;
  onImportSuccess: (result: RepositoryImportResponse) => Promise<void>;
  onLog: (level: "info" | "warn" | "error", message: string) => void;
}

export function WelcomeImportView({
  health,
  activeRepoName,
  onImportSuccess,
  onLog,
}: WelcomeImportViewProps) {
  const [githubUrl, setGithubUrl] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [progressStage, setProgressStage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleGitHubSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = githubUrl.trim();
    if (!trimmed) {
      setErrorMessage("Enter a public GitHub repository URL.");
      return;
    }

    setErrorMessage(null);
    setIsImporting(true);
    setProgressStage(`Fetching and analyzing ${trimmed}...`);
    onLog("info", `Starting GitHub repository import: ${trimmed}`);

    try {
      const result = await importGitHubRepository(trimmed);
      setProgressStage("Loading dependency workspace...");
      await onImportSuccess(result);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to import GitHub repository.";
      setErrorMessage(msg);
      onLog("error", `GitHub import failed: ${msg}`);
    } finally {
      setIsImporting(false);
      setProgressStage(null);
    }
  };

  const processZipFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setErrorMessage("Only .zip archives are supported.");
      onLog("warn", `Rejected non-ZIP file: ${file.name}`);
      return;
    }

    setSelectedFile(file);
    setErrorMessage(null);
    setIsImporting(true);
    setProgressStage(
      `Extracting and parsing ${file.name} (${(file.size / 1024).toFixed(1)} KB)...`
    );
    onLog("info", `Uploading ZIP archive: ${file.name}`);

    try {
      const result = await uploadRepositoryZip(file);
      setProgressStage("Loading dependency workspace...");
      await onImportSuccess(result);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to upload and analyze ZIP archive.";
      setErrorMessage(msg);
      onLog("error", `ZIP upload failed: ${msg}`);
    } finally {
      setIsImporting(false);
      setProgressStage(null);
    }
  };

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void processZipFile(file);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isImporting) return;
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void processZipFile(file);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-8 py-8">
      {/* Header */}
      <div className="border-b border-zinc-200 pb-5">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-[18px] font-semibold tracking-tight text-zinc-900">
            Import Repository
          </h1>
          {activeRepoName && (
            <span className="rounded border border-zinc-200 bg-[#FAFAFA] px-2.5 py-0.5 font-mono text-[11px] text-zinc-600">
              Active: {activeRepoName}
            </span>
          )}
        </div>
        <p className="mt-1 text-[13px] text-zinc-600">
          Deterministic, static dependency analysis for JavaScript and TypeScript
          codebases. Inspect file relationships, circular imports, and change impact
          without executing uploaded source code.
        </p>
      </div>

      {/* Progress Banner */}
      {isImporting && progressStage && (
        <div className="mt-4 flex items-center gap-2.5 rounded border border-blue-200 bg-blue-50/60 px-3.5 py-2.5 text-[12.5px] text-blue-900">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-700" />
          <span>{progressStage}</span>
        </div>
      )}

      {/* Error Banner */}
      {errorMessage && (
        <div className="mt-4 flex items-start gap-2 rounded border border-red-200 bg-red-50/70 px-3.5 py-2.5 text-[12.5px] text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* GitHub URL Import */}
      <section className="border-b border-zinc-200 py-6">
        <div className="flex items-center gap-2">
          <FolderGit2 className="h-4 w-4 text-zinc-700" strokeWidth={1.75} />
          <h2 className="text-[13.5px] font-semibold text-zinc-900">
            Public GitHub Repository
          </h2>
        </div>
        <p className="mt-1 text-[12.5px] text-zinc-500">
          Enter a public repository URL (for example{" "}
          <code className="rounded bg-zinc-100 px-1 py-0.5 text-[11.5px] text-zinc-800">
            https://github.com/owner/repository
          </code>
          ). Directories such as{" "}
          <code className="rounded bg-zinc-100 px-1 py-0.5 text-[11.5px] text-zinc-800">
            node_modules
          </code>
          ,{" "}
          <code className="rounded bg-zinc-100 px-1 py-0.5 text-[11.5px] text-zinc-800">
            .git
          </code>
          ,{" "}
          <code className="rounded bg-zinc-100 px-1 py-0.5 text-[11.5px] text-zinc-800">
            dist
          </code>
          , and{" "}
          <code className="rounded bg-zinc-100 px-1 py-0.5 text-[11.5px] text-zinc-800">
            build
          </code>{" "}
          are ignored automatically.
        </p>

        <form onSubmit={(e) => void handleGitHubSubmit(e)} className="mt-3.5 flex gap-2">
          <input
            type="url"
            value={githubUrl}
            onChange={(e) => setGithubUrl(e.target.value)}
            disabled={isImporting}
            placeholder="https://github.com/owner/repository"
            className="flex-1 rounded border border-zinc-300 bg-white px-3 py-1.5 font-mono text-[12.5px] text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none disabled:bg-zinc-50"
          />
          <button
            type="submit"
            disabled={isImporting}
            className="rounded bg-zinc-900 px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {isImporting ? "Analyzing..." : "Import & Analyze"}
          </button>
        </form>
      </section>

      {/* ZIP Upload */}
      <section className="border-b border-zinc-200 py-6">
        <div className="flex items-center gap-2">
          <Archive className="h-4 w-4 text-zinc-700" strokeWidth={1.75} />
          <h2 className="text-[13.5px] font-semibold text-zinc-900">
            Upload ZIP Archive
          </h2>
        </div>
        <p className="mt-1 text-[12.5px] text-zinc-500">
          Drop or browse a{" "}
          <code className="rounded bg-zinc-100 px-1 py-0.5 text-[11.5px] text-zinc-800">
            .zip
          </code>{" "}
          project archive. Extracted safely into an isolated temporary workspace with
          path-traversal protection. Maximum archive size: 50 MB, up to 5,000 files.
        </p>

        <label
          onDragOver={(e) => {
            e.preventDefault();
            if (!isImporting) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`mt-3.5 flex cursor-pointer items-center justify-between rounded border border-dashed px-4 py-4 transition-colors ${
            isDragging
              ? "border-blue-600 bg-blue-50/40"
              : "border-zinc-300 bg-[#FAFAFA] hover:border-zinc-400 hover:bg-zinc-50"
          } ${isImporting ? "pointer-events-none opacity-60" : ""}`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <Upload className="h-4 w-4 shrink-0 text-zinc-500" />
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-medium text-zinc-800">
                {selectedFile ? (
                  <span className="font-mono">
                    {selectedFile.name}{" "}
                    <span className="font-normal text-zinc-500">
                      ({formatBytes(selectedFile.size)})
                    </span>
                  </span>
                ) : (
                  "Drop a .zip archive here or select from disk"
                )}
              </div>
              <div className="mt-0.5 text-[11.5px] text-zinc-500">
                Indexes .js, .jsx, .ts, and .tsx modules statically (50 MB max)
              </div>
            </div>
          </div>
          <span className="shrink-0 rounded border border-zinc-300 bg-white px-2.5 py-1 text-[12px] font-medium text-zinc-700">
            Browse...
          </span>
          <input
            type="file"
            accept=".zip,application/zip"
            onChange={handleFileInputChange}
            disabled={isImporting}
            className="sr-only"
          />
        </label>
      </section>

      {/* Deterministic Analysis Specification */}
      <section className="py-6">
        <h3 className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
          Static Analysis Scope
        </h3>
        <dl className="mt-3 grid grid-cols-1 gap-x-8 gap-y-2.5 text-[12px] sm:grid-cols-2">
          <div className="flex justify-between border-b border-zinc-100 pb-1.5">
            <dt className="text-zinc-500">Supported Languages</dt>
            <dd className="font-mono text-zinc-800">
              {health?.supported_languages.join(", ") ?? ".js, .jsx, .ts, .tsx"}
            </dd>
          </div>
          <div className="flex justify-between border-b border-zinc-100 pb-1.5">
            <dt className="text-zinc-500">Parser Engine</dt>
            <dd className="font-mono text-zinc-800">Babel AST + NetworkX</dd>
          </div>
          <div className="flex justify-between border-b border-zinc-100 pb-1.5">
            <dt className="text-zinc-500">Module Resolution</dt>
            <dd className="font-mono text-zinc-800">
              Relative, index, tsconfig paths
            </dd>
          </div>
          <div className="flex justify-between border-b border-zinc-100 pb-1.5">
            <dt className="text-zinc-500">Code Execution</dt>
            <dd className="font-mono text-zinc-800">Disabled (static only)</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
