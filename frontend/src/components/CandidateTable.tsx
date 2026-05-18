import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Popover from "@radix-ui/react-popover";
import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  SortingState,
  useReactTable,
} from "@tanstack/react-table";
import {
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Columns3,
  Copy,
  CopyCheck,
  Download,
  FileSearch,
  Loader2,
  MapPin,
  MoreHorizontal,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCvUpload } from "../hooks/useCvUpload";
import { STATUS_CONFIG, formatExperience, type Candidate } from "../lib/types";
import { useCandidateStore } from "../stores/useCandidateStore";
import { fullName, hasDisplayName } from "../lib/utils";
import { Missing } from "./Missing";

const SORT_KEY = "cv_table_sort";

function latestTitle(c: Candidate): string {
  return c.work_history[0]?.job_title ?? c.seniority_level ?? "Non renseigné";
}

const DEFAULT_VISIBLE: Record<string, boolean> = {
  status: true,
  title: true,
  experience: true,
  location: true,
  tags: true,
};
const VISIBILITY_KEY = "cv_col_visibility";

export function CandidateTable() {
  const candidates = useCandidateStore((s) => s.candidates);
  const totalCandidates = useCandidateStore((s) => s.totalCandidates);
  const filters = useCandidateStore((s) => s.filters);
  const loading = useCandidateStore((s) => s.loading);
  const error = useCandidateStore((s) => s.error);
  const selectedCandidateId = useCandidateStore((s) => s.selectedCandidateId);
  const selectedIds = useCandidateStore((s) => s.selectedIds);
  const searchQuery = useCandidateStore((s) => s.searchQuery);
  const setSearchQuery = useCandidateStore((s) => s.setSearchQuery);
  const selectCandidate = useCandidateStore((s) => s.selectCandidate);
  const toggleInSelection = useCandidateStore((s) => s.toggleInSelection);
  const selectRange = useCandidateStore((s) => s.selectRange);
  const selectAll = useCandidateStore((s) => s.selectAll);
  const clearSelection = useCandidateStore((s) => s.clearSelection);
  const openProfile = useCandidateStore((s) => s.openProfile);
  const deleteCandidate = useCandidateStore((s) => s.deleteCandidate);
  const patchCandidate = useCandidateStore((s) => s.patchCandidate);
  const exportCurrent = useCandidateStore((s) => s.exportCurrent);
  const matchByJD = useCandidateStore((s) => s.matchByJD);
  const toggleTagFilter = useCandidateStore((s) => s.toggleTagFilter);
  const fetchCandidates = useCandidateStore((s) => s.fetchCandidates);
  const resetFilters = useCandidateStore((s) => s.resetFilters);

  const [sorting, setSorting] = useState<SortingState>(() => {
    try {
      return JSON.parse(localStorage.getItem(SORT_KEY) ?? "[]") as SortingState;
    } catch {
      return [];
    }
  });
  const [colVisible, setColVisible] = useState<Record<string, boolean>>(() => {
    try {
      return { ...DEFAULT_VISIBLE, ...(JSON.parse(localStorage.getItem(VISIBILITY_KEY) ?? "{}") as Record<string, boolean>) };
    } catch {
      return { ...DEFAULT_VISIBLE };
    }
  });
  const [isDragOver, setIsDragOver] = useState(false);
  const [jdOpen, setJdOpen] = useState(false);
  const [jdText, setJdText] = useState("");
  const [jdLoading, setJdLoading] = useState(false);
  const { state: uploadState, upload } = useCvUpload();

  async function handleJDMatch() {
    if (!jdText.trim()) return;
    setJdLoading(true);
    try {
      await matchByJD(jdText.trim());
      setJdOpen(false);
    } finally {
      setJdLoading(false);
    }
  }
  const searchInputRef = useRef<HTMLInputElement>(null);
  const tableBodyRef = useRef<HTMLTableSectionElement>(null);
  const orderedIdsRef = useRef<string[]>([]);
  const selSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const toggleCol = useCallback((id: string) => {
    setColVisible((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      localStorage.setItem(VISIBILITY_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  useEffect(() => {
    localStorage.setItem(SORT_KEY, JSON.stringify(sorting));
  }, [sorting]);

  // Keyboard navigation
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const inInput =
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable;

      if (e.key === "/" && !inInput) {
        e.preventDefault();
        searchInputRef.current?.focus?.();
        return;
      }
      if (e.key === "Escape") {
        if (searchInputRef.current && document.activeElement === searchInputRef.current) {
          searchInputRef.current.blur();
          return;
        }
        clearSelection();
        return;
      }
      if (inInput) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectAll(orderedIdsRef.current);
        return;
      }

      const ids = orderedIdsRef.current;
      const idx = ids.indexOf(selectedCandidateId ?? "");

      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = ids[Math.min(idx + 1, ids.length - 1)];
        if (next) selectCandidate(next);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prev = ids[Math.max(idx - 1, 0)];
        if (prev) selectCandidate(prev);
      } else if (e.key === "Enter" && selectedCandidateId) {
        openProfile();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedCandidateId, selectCandidate, clearSelection, selectAll, openProfile]);

  // Scroll selected row into view
  useEffect(() => {
    if (!selectedCandidateId) return;
    const row = tableBodyRef.current?.querySelector<HTMLElement>(`[data-id="${selectedCandidateId}"]`);
    if (row) row.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selectedCandidateId]);

  function dragHasFiles(e: React.DragEvent): boolean {
    return Array.from(e.dataTransfer.types).includes("Files");
  }

  const columns = useMemo<ColumnDef<Candidate>[]>(
    () => [
      {
        id: "name",
        header: "Nom",
        accessorFn: fullName,
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="truncate font-medium">{hasDisplayName(c) ? fullName(c) : <Missing />}</span>
                {c.needs_review && (
                  <span
                    title="Extraction incomplète — à revoir"
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-orange-50 px-1.5 py-0.5 text-[10px] font-medium text-orange-700"
                  >
                    <AlertTriangle className="h-2.5 w-2.5" />
                    À revoir
                  </span>
                )}
                {c.duplicate_of && (
                  <span
                    title="Doublon — clic pour ouvrir l'original"
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700"
                  >
                    <CopyCheck className="h-2.5 w-2.5" />
                    Doublon
                  </span>
                )}
              </div>
              <div className="truncate text-xs text-zinc-500">{c.email ? c.email : <Missing />}</div>
            </div>
          );
        },
      },
      {
        id: "status",
        header: "Statut",
        accessorFn: (c) => c.status,
        cell: ({ row }) => {
          const cfg = STATUS_CONFIG[row.original.status] ?? STATUS_CONFIG.new;
          return (
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${cfg.bg} ${cfg.text}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
              {cfg.label}
            </span>
          );
        },
      },
      {
        id: "title",
        header: "Poste",
        accessorFn: latestTitle,
        cell: ({ row }) => {
          const t = row.original.work_history[0]?.job_title ?? row.original.seniority_level;
          return <span className="truncate text-sm">{t ? t : <Missing />}</span>;
        },
      },
      {
        id: "experience",
        header: "Exp",
        accessorFn: (c) => c.years_of_experience ?? 0,
        cell: ({ row }) =>
          row.original.years_of_experience == null ? (
            <Missing />
          ) : (
            <span className="font-medium">{formatExperience(row.original.years_of_experience)} ans</span>
          ),
      },
      {
        id: "location",
        header: "Lieu",
        accessorFn: (c) => c.location ?? "",
        cell: ({ row }) => (
          <span className="flex min-w-0 items-center gap-1 truncate text-zinc-700">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            {row.original.location ? row.original.location : <Missing />}
          </span>
        ),
      },
      {
        id: "tags",
        header: "Étiquettes",
        enableSorting: false,
        accessorFn: (c) => c.tags.map((t) => t.name).join(", "),
        cell: ({ row }) => {
          const tags = row.original.tags;
          if (tags.length === 0) return null;
          const visible = tags.slice(0, 2);
          const extra = tags.length - 2;
          return (
            <div className="flex items-center gap-0.5 flex-wrap">
              {visible.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={(e) => { e.stopPropagation(); toggleTagFilter(t.id); void fetchCandidates(); }}
                  title="Filtrer par cette étiquette"
                  className="rounded-full px-1.5 py-0.5 text-xs font-medium cursor-pointer hover:opacity-70 transition-opacity"
                  style={{ backgroundColor: t.colour + "22", color: t.colour }}
                >
                  {t.name}
                </button>
              ))}
              {extra > 0 && <span className="text-xs text-zinc-400">+{extra}</span>}
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        size: 40,
        cell: ({ row }) => (
          <RowMenu
            candidate={row.original}
            onOpen={() => { selectCandidate(row.original.id); openProfile(); }}
            onOpenOriginal={
              row.original.duplicate_of
                ? () => {
                    selectCandidate(row.original.duplicate_of as string);
                    openProfile();
                  }
                : undefined
            }
            onMarkReviewed={
              row.original.needs_review
                ? () => void patchCandidate(row.original.id, { needs_review: false })
                : undefined
            }
            onArchive={() => void patchCandidate(row.original.id, { status: "archived" })}
            onDeletePermanent={() => void deleteCandidate(row.original.id)}
          />
        ),
      },
    ],
    [selectCandidate, openProfile, patchCandidate, deleteCandidate, toggleTagFilter, fetchCandidates],
  );

  const visibleColumns = columns.filter((col) => {
    const id = col.id as string;
    if (id === "name" || id === "actions") return true;
    return colVisible[id] !== false;
  });

  const table = useReactTable({
    data: candidates,
    columns: visibleColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const orderedRows = table.getRowModel().rows;
  orderedIdsRef.current = orderedRows.map((r) => r.original.id);
  const activeFilterCount =
    (filters.minExperience > 0 ? 1 : 0) +
    (filters.maxExperience < 30 ? 1 : 0) +
    filters.selectedSkills.length +
    filters.selectedStatuses.length +
    filters.selectedTagIds.length +
    (filters.collectionId ? 1 : 0) +
    filters.locationContains.length +
    filters.selectedSeniorities.length +
    (filters.parsedAfter || filters.parsedBefore ? 1 : 0) +
    (filters.hasEmail !== null ? 1 : 0) +
    (filters.hasPhone !== null ? 1 : 0) +
    filters.selectedRoles.length +
    filters.selectedLanguages.length +
    (filters.duplicatesOnly !== null ? 1 : 0) +
    (filters.needsReviewOnly !== null ? 1 : 0);
  const backendCandidateCount = totalCandidates ?? candidates.length;
  const listIsConstrained = activeFilterCount > 0 || searchQuery.trim().length > 0;
  const hiddenByViewState = backendCandidateCount > 0 && candidates.length === 0;

  return (
    <section
      className="relative flex h-full min-h-0 flex-col"
      onDragEnter={(e) => { if (dragHasFiles(e)) { e.preventDefault(); setIsDragOver(true); } }}
      onDragOver={(e) => { if (dragHasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setIsDragOver(false); }}
      onDrop={(e) => { if (!dragHasFiles(e)) return; e.preventDefault(); setIsDragOver(false); void upload(e.dataTransfer.files); }}
    >
      {/* Toolbar */}
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line/60 px-3">
        <div className="relative flex-1 min-w-0">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            ref={searchInputRef}
            type="search"
            placeholder="Rechercher… (appuyez /)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 w-full rounded-xl border border-line/60 bg-white/60 pl-8 pr-3 text-sm placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:bg-white/90 transition-all"
          />
        </div>
        {selectedIds.length > 1 ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-medium text-brand-700 tabular-nums">
            {selectedIds.length} sélectionnés
            <button
              type="button"
              onClick={clearSelection}
              className="grid h-3.5 w-3.5 place-items-center rounded-full hover:bg-brand-200"
              title="Effacer la sélection (Échap)"
              aria-label="Effacer la sélection"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ) : (
          <span className="shrink-0 text-xs text-zinc-400 tabular-nums">
            {backendCandidateCount !== candidates.length
              ? `${candidates.length}/${backendCandidateCount}`
              : candidates.length}
          </span>
        )}
        {loading && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand-500" />}

        {/* Column visibility */}
        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" className="grid h-8 w-8 place-items-center rounded-xl border border-line/60 text-zinc-500 hover:bg-black/5 transition-colors" title="Colonnes visibles">
              <Columns3 className="h-4 w-4" />
            </button>
          </Popover.Trigger>
          <Popover.Content align="end" className="z-20 w-40 rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl p-2 shadow-float">
            {(["status", "title", "experience", "location", "tags"] as const).map((id) => (
              <label key={id} className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm hover:bg-zinc-50 capitalize">
                <input
                  type="checkbox"
                  checked={colVisible[id] !== false}
                  onChange={() => toggleCol(id)}
                  className="accent-brand-700"
                />
                {id === "status" ? "Statut" : id === "title" ? "Poste" : id === "experience" ? "Exp" : id === "location" ? "Lieu" : "Étiquettes"}
              </label>
            ))}
          </Popover.Content>
        </Popover.Root>

        {/* JD match */}
        <button
          type="button"
          onClick={() => setJdOpen(true)}
          className="grid h-8 w-8 place-items-center rounded-xl border border-line/60 text-zinc-500 hover:bg-black/5 transition-colors"
          title="Recherche par fiche de poste"
        >
          <FileSearch className="h-4 w-4" />
        </button>

        {/* Export */}
        <button
          type="button"
          onClick={() => void exportCurrent()}
          className="grid h-8 w-8 place-items-center rounded-xl border border-line/60 text-zinc-500 hover:bg-black/5 transition-colors"
          title="Exporter en CSV"
        >
          <Download className="h-4 w-4" />
        </button>
      </div>

      {error && <div className="shrink-0 border-b border-line bg-red-50 px-4 py-2 text-sm text-signal-red">{error}</div>}
      {uploadState.kind === "uploading" && (
        <div className="shrink-0 border-b border-line bg-brand-50 px-4 py-2 text-sm text-brand-800">
          Envoi de {uploadState.total} fichier{uploadState.total === 1 ? "" : "s"}…
        </div>
      )}
      {uploadState.kind === "done" && (
        <div className="shrink-0 border-b border-line bg-green-50 px-4 py-2 text-sm text-green-800">
          {uploadState.saved > 0 ? `${uploadState.saved} CV${uploadState.saved === 1 ? "" : "s"} ajouté${uploadState.saved === 1 ? "" : "s"} · traitement en cours` : "Aucun PDF envoyé"}
          {uploadState.skipped > 0 && ` · ${uploadState.skipped} ignoré${uploadState.skipped === 1 ? "" : "s"}`}
        </div>
      )}
      {uploadState.kind === "error" && (
        <div className="shrink-0 border-b border-line bg-red-50 px-4 py-2 text-sm text-signal-red">{uploadState.message}</div>
      )}

      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-brand-50/95 backdrop-blur-sm">
          <Upload className="mb-3 h-10 w-10 text-brand-700" />
          <p className="text-base font-semibold text-brand-800">Déposez des PDFs pour ajouter des CVs</p>
          <p className="mt-1 text-sm text-brand-700">Ils seront indexés automatiquement</p>
        </div>
      )}

      <div className="min-h-0 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-white/80 backdrop-blur-sm text-left text-xs uppercase tracking-wide text-zinc-400">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => (
                  <th key={h.id} className="border-b border-line px-3 py-3 font-semibold">
                    {h.column.getCanSort() ? (
                      <button
                        type="button"
                        onClick={h.column.getToggleSortingHandler()}
                        className="flex items-center gap-1"
                      >
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        <ArrowDownUp className="h-3 w-3 shrink-0 opacity-50" />
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody ref={tableBodyRef} className="select-none">
            {orderedRows.map((row) => {
              const id = row.original.id;
              const isSelected = selSet.has(id);
              const isActive = selectedCandidateId === id;
              return (
                <tr
                  key={row.id}
                  data-id={id}
                  onMouseDown={(e) => {
                    // Stop the browser's native text/range selection when
                    // shift- or cmd/ctrl-clicking rows.
                    if (e.shiftKey || e.metaKey || e.ctrlKey) e.preventDefault();
                  }}
                  onClick={(e) => {
                    if (e.shiftKey) selectRange(orderedIdsRef.current, id);
                    else if (e.metaKey || e.ctrlKey) toggleInSelection(id);
                    else selectCandidate(id);
                  }}
                  onDoubleClick={() => { selectCandidate(id); openProfile(); }}
                  className={`group cursor-pointer border-b border-line/40 transition-colors ${
                    isSelected
                      ? isActive
                        ? "bg-brand-100/80"
                        : "bg-brand-50/80"
                      : "hover:bg-black/[0.025]"
                  }`}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="truncate px-3 py-2.5 align-middle">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>

        {candidates.length === 0 && !loading && (
          <div className="grid h-64 place-items-center px-6 text-center">
            <div>
              {hiddenByViewState ? (
                <>
                  <Search className="mx-auto mb-3 h-8 w-8 text-zinc-300" />
                  <p className="text-sm font-medium text-zinc-700">
                    Aucun candidat dans cette vue
                  </p>
                  <p className="mt-1 text-sm text-zinc-500">
                    {backendCandidateCount} candidat{backendCandidateCount === 1 ? "" : "s"} existe{backendCandidateCount === 1 ? "" : "nt"} en base
                    {listIsConstrained ? ", mais les filtres ou la recherche les masquent." : ", mais la liste actuelle est vide."}
                  </p>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mx-auto mt-3 inline-flex h-8 items-center gap-2 rounded-xl border border-line px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Réinitialiser
                  </button>
                </>
              ) : searchQuery ? (
                <>
                  <Search className="mx-auto mb-3 h-8 w-8 text-zinc-300" />
                  <p className="text-sm font-medium text-zinc-700">Aucun résultat pour &ldquo;{searchQuery}&rdquo;</p>
                  <p className="mt-1 text-sm text-zinc-500">Essayez un autre terme ou réinitialisez les filtres.</p>
                </>
              ) : (
                <>
                  <Upload className="mx-auto mb-3 h-8 w-8 text-zinc-400" />
                  <p className="text-sm font-medium text-zinc-700">Aucun candidat pour l'instant</p>
                  <p className="mt-1 text-sm text-zinc-500">
                    Déposez des CVs ici, ou cliquez <span className="font-medium text-brand-700">Ajouter des CVs</span> dans la barre latérale.
                  </p>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <Dialog.Root open={jdOpen} onOpenChange={(v) => { setJdOpen(v); if (!v) setJdText(""); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/20 backdrop-blur-md" />
          <Dialog.Content className="fixed left-1/2 top-[18%] z-50 w-full max-w-lg -translate-x-1/2 rounded-3xl border border-line/50 bg-white/92 backdrop-blur-3xl p-5 shadow-float focus:outline-none">
            <div className="mb-3 flex items-center justify-between">
              <Dialog.Title className="text-sm font-semibold">Recherche par fiche de poste</Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" className="grid h-7 w-7 place-items-center text-zinc-500 hover:text-zinc-800">
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
            <p className="mb-3 text-xs text-zinc-500">
              Collez une fiche de poste — les candidats les plus proches sont classés par similarité sémantique.
            </p>
            <textarea
              value={jdText}
              onChange={(e) => setJdText(e.target.value)}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void handleJDMatch(); }}
              placeholder="Collez la description du poste ici…"
              rows={8}
              autoFocus
              className="w-full resize-none rounded-xl border border-line/60 bg-white/70 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-700 transition-all"
            />
            <div className="mt-3 flex items-center justify-end gap-2">
              <Dialog.Close asChild>
                <button type="button" className="h-9 rounded-xl border border-line px-4 text-sm text-zinc-600 hover:bg-zinc-50 transition-colors">
                  Annuler
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={() => void handleJDMatch()}
                disabled={!jdText.trim() || jdLoading}
                className="flex h-9 items-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {jdLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Rechercher
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}

function RowMenu({
  candidate,
  onOpen,
  onOpenOriginal,
  onMarkReviewed,
  onArchive,
  onDeletePermanent,
}: {
  candidate: Candidate;
  onOpen: () => void;
  onOpenOriginal?: () => void;
  onMarkReviewed?: () => void;
  onArchive: () => void;
  onDeletePermanent: () => void;
}) {
  function confirmDelete() {
    if (window.confirm(`Supprimer définitivement ${[candidate.first_name, candidate.last_name].filter(Boolean).join(" ") || "ce candidat"} ? Cette action est irréversible.`)) {
      onDeletePermanent();
    }
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          className="grid h-6 w-6 place-items-center rounded text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-zinc-100 hover:text-zinc-700"
          aria-label="Row actions"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 w-48 rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl py-1.5 shadow-float"
          onClick={(e) => e.stopPropagation()}
        >
          <DropdownMenu.Item
            onSelect={onOpen}
            className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-zinc-50 focus:outline-none"
          >
            <UserRound className="h-3.5 w-3.5 text-zinc-400" />
            Voir le profil
          </DropdownMenu.Item>
          {onOpenOriginal && (
            <DropdownMenu.Item
              onSelect={onOpenOriginal}
              className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-zinc-50 focus:outline-none"
            >
              <CopyCheck className="h-3.5 w-3.5 text-amber-600" />
              Ouvrir l'original
            </DropdownMenu.Item>
          )}
          {onMarkReviewed && (
            <DropdownMenu.Item
              onSelect={onMarkReviewed}
              className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-zinc-50 focus:outline-none"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
              Marquer comme vérifié
            </DropdownMenu.Item>
          )}
          {candidate.email && (
            <DropdownMenu.Item
              onSelect={() => void navigator.clipboard.writeText(candidate.email!)}
              className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-zinc-50 focus:outline-none"
            >
              <Copy className="h-3.5 w-3.5 text-zinc-400" />
              Copier l'e-mail
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item
            onSelect={() => {
              const tagNames = candidate.tags.map((t) => t.name).join(", ");
              void navigator.clipboard.writeText(
                `${[candidate.first_name, candidate.last_name].filter(Boolean).join(" ")}\t${candidate.email ?? ""}\t${tagNames}`,
              );
            }}
            className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-zinc-50 focus:outline-none"
          >
            <Tag className="h-3.5 w-3.5 text-zinc-400" />
            Copier les données
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 border-t border-line" />
          <DropdownMenu.Item
            onSelect={onArchive}
            className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm text-zinc-600 hover:bg-zinc-50 focus:outline-none"
          >
            <Trash2 className="h-3.5 w-3.5 text-zinc-400" />
            Mettre à la corbeille
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={confirmDelete}
            className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm text-signal-red hover:bg-red-50 focus:outline-none"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Supprimer définitivement
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
