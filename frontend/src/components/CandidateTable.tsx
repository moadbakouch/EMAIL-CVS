import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowDownUp, MapPin, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { useCvUpload } from "../hooks/useCvUpload";
import type { Candidate } from "../lib/types";
import { useCandidateStore } from "../stores/useCandidateStore";

function fullName(candidate: Candidate): string {
  const name = [candidate.first_name, candidate.last_name].filter(Boolean).join(" ");
  return name || candidate.email || "Unknown candidate";
}

function latestTitle(candidate: Candidate): string {
  return candidate.work_history[0]?.job_title ?? candidate.seniority_level ?? "Unspecified";
}

export function CandidateTable() {
  const candidates = useCandidateStore((state) => state.candidates);
  const loading = useCandidateStore((state) => state.loading);
  const error = useCandidateStore((state) => state.error);
  const openProfile = useCandidateStore((state) => state.openProfile);
  const [sorting, setSorting] = useState<SortingState>([]);
  const { state: uploadState, upload } = useCvUpload();
  const [isDragOver, setIsDragOver] = useState(false);

  function dragHasFiles(e: React.DragEvent): boolean {
    return Array.from(e.dataTransfer.types).includes("Files");
  }

  const columns = useMemo<ColumnDef<Candidate>[]>(
    () => [
      {
        id: "name",
        header: "Name",
        accessorFn: fullName,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium">{fullName(row.original)}</div>
            <div className="truncate text-xs text-zinc-500">{row.original.email ?? "No email"}</div>
          </div>
        ),
      },
      {
        id: "title",
        header: "Title",
        accessorFn: latestTitle,
        cell: ({ row }) => <span className="truncate">{latestTitle(row.original)}</span>,
      },
      {
        id: "experience",
        header: "Exp",
        accessorFn: (candidate) => candidate.years_of_experience ?? 0,
        cell: ({ row }) => (
          <span className="font-medium">{row.original.years_of_experience ?? "-"} yrs</span>
        ),
      },
      {
        id: "location",
        header: "Location",
        accessorFn: (candidate) => candidate.location ?? "",
        cell: ({ row }) => (
          <span className="flex min-w-0 items-center gap-1 truncate text-zinc-700">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            {row.original.location ?? "-"}
          </span>
        ),
      },
    ],
    [],
  );

  const table = useReactTable({
    data: candidates,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <section
      className="relative flex min-h-0 flex-col bg-white"
      onDragEnter={(e) => {
        if (dragHasFiles(e)) {
          e.preventDefault();
          setIsDragOver(true);
        }
      }}
      onDragOver={(e) => {
        if (dragHasFiles(e)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={(e) => {
        if (!dragHasFiles(e)) return;
        e.preventDefault();
        setIsDragOver(false);
        void upload(e.dataTransfer.files);
      }}
    >
      <div className="flex h-14 items-center justify-between border-b border-line px-4">
        <div>
          <h1 className="text-sm font-semibold">Candidates</h1>
          <p className="text-xs text-zinc-500">{candidates.length} indexed profiles</p>
        </div>
        {loading ? <span className="text-xs font-medium text-brand-700">Syncing</span> : null}
      </div>
      {error ? <div className="border-b border-line bg-red-50 px-4 py-2 text-sm text-signal-red">{error}</div> : null}
      {uploadState.kind === "uploading" && (
        <div className="border-b border-line bg-brand-50 px-4 py-2 text-sm text-brand-800">
          Uploading {uploadState.total} file{uploadState.total === 1 ? "" : "s"}…
        </div>
      )}
      {uploadState.kind === "done" && (
        <div className="border-b border-line bg-green-50 px-4 py-2 text-sm text-green-800">
          {uploadState.saved > 0
            ? `${uploadState.saved} CV${uploadState.saved === 1 ? "" : "s"} added · processing in background`
            : "No PDFs uploaded"}
          {uploadState.skipped > 0 && ` · ${uploadState.skipped} skipped (not PDF)`}
        </div>
      )}
      {uploadState.kind === "error" && (
        <div className="border-b border-line bg-red-50 px-4 py-2 text-sm text-signal-red">{uploadState.message}</div>
      )}
      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-brand-50/95 backdrop-blur-sm">
          <Upload className="mb-3 h-10 w-10 text-brand-700" />
          <p className="text-base font-semibold text-brand-800">Drop PDFs to add CVs</p>
          <p className="mt-1 text-sm text-brand-700">They&apos;ll be indexed automatically</p>
        </div>
      )}
      <div className="min-h-0 overflow-auto">
        <table className="w-full table-fixed text-sm">
          <thead className="sticky top-0 z-10 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <th key={header.id} className="border-b border-line px-4 py-3 font-semibold">
                    <button
                      type="button"
                      onClick={header.column.getToggleSortingHandler()}
                      className="flex max-w-full items-center gap-1 truncate"
                    >
                      <span className="truncate">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </span>
                      <ArrowDownUp className="h-3 w-3 shrink-0" />
                    </button>
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                onClick={() => openProfile(row.original.id)}
                className="cursor-pointer border-b border-line bg-white hover:bg-brand-50"
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-4 py-3 align-middle">
                    <div className="truncate">{flexRender(cell.column.columnDef.cell, cell.getContext())}</div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {candidates.length === 0 && !loading ? (
          <div className="grid h-64 place-items-center px-6 text-center">
            <div>
              <Upload className="mx-auto mb-3 h-8 w-8 text-zinc-400" />
              <p className="text-sm font-medium text-zinc-700">No candidates yet</p>
              <p className="mt-1 text-sm text-zinc-500">
                Drop PDF CVs here, or click <span className="font-medium text-brand-700">Add CVs</span> in the sidebar.
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
