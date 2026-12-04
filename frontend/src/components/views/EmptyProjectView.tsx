import { FolderInput } from "lucide-react";

interface EmptyProjectViewProps {
  title: string;
  description: string;
  onGoToImport: () => void;
}

export function EmptyProjectView({
  title,
  description,
  onGoToImport,
}: EmptyProjectViewProps) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <div className="max-w-md">
        <h2 className="text-[15px] font-semibold text-zinc-900">{title}</h2>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-500">
          {description}
        </p>
        <button
          type="button"
          onClick={onGoToImport}
          className="mt-4 inline-flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-3 py-1.5 text-[12px] font-medium text-zinc-800 hover:bg-zinc-50"
        >
          <FolderInput className="h-3.5 w-3.5 text-blue-700" />
          <span>Import Repository</span>
        </button>
      </div>
    </div>
  );
}
