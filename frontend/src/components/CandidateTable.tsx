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
  Archive,
  ArchiveRestore,
  ArrowDownUp,
  Check,
  CheckCircle2,
  Columns3,
  Copy,
  CopyCheck,
  Download,
  FileSearch,
  Loader2,
  MapPin,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { useCvUpload } from "../hooks/useCvUpload";
import {
  ALL_STATUSES,
  STATUS_CONFIG,
  TAG_PALETTE,
  formatExperience,
  type Candidate,
} from "../lib/types";
import { exportSelection, synthesizeMissing } from "../lib/api";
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
  const setTableOrder = useCandidateStore((s) => s.setTableOrder);
  const openProfile = useCandidateStore((s) => s.openProfile);
  const deleteCandidate = useCandidateStore((s) => s.deleteCandidate);
  const patchCandidate = useCandidateStore((s) => s.patchCandidate);
  const exportCurrent = useCandidateStore((s) => s.exportCurrent);
  const matchByJD = useCandidateStore((s) => s.matchByJD);
  const toggleTagFilter = useCandidateStore((s) => s.toggleTagFilter);
  const fetchCandidates = useCandidateStore((s) => s.fetchCandidates);
  const resetFilters = useCandidateStore((s) => s.resetFilters);
  const trashView = useCandidateStore((s) => s.trashView);
  const allTags = useCandidateStore((s) => s.allTags);
  const fetchTags = useCandidateStore((s) => s.fetchTags);
  const addTag = useCandidateStore((s) => s.addTag);
  const removeTag = useCandidateStore((s) => s.removeTag);
  const createTag = useCandidateStore((s) => s.createTag);

  useEffect(() => {
    if (allTags.length === 0) void fetchTags();
  }, [allTags.length, fetchTags]);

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
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; candidate: Candidate } | null>(null);
  const [jdOpen, setJdOpen] = useState(false);
  const [jdText, setJdText] = useState("");
  const [jdLoading, setJdLoading] = useState(false);
  const [synthBusy, setSynthBusy] = useState(false);
  const [synthMsg, setSynthMsg] = useState<string | null>(null);

  async function handleGenerateAll() {
    setSynthBusy(true);
    setSynthMsg(null);
    try {
      const { queued } = await synthesizeMissing();
      setSynthMsg(
        queued > 0
          ? `Génération IA lancée pour ${queued} candidat${queued === 1 ? "" : "s"} — les champs se rempliront progressivement (rafraîchissement automatique).`
          : "Tous les candidats ont déjà leurs champs IA.",
      );
      // The backfill runs server-side; periodically refetch so populated
      // fields appear without a manual refresh. Bounded so it can't loop.
      if (queued > 0) {
        let n = 0;
        const tick = window.setInterval(() => {
          n += 1;
          void fetchCandidates();
          if (n >= 12) {
            window.clearInterval(tick);
            setSynthMsg(null);
          }
        }, 20000);
      } else {
        setTimeout(() => setSynthMsg(null), 8000);
      }
    } catch {
      setSynthMsg("Échec du lancement de la génération IA.");
      setTimeout(() => setSynthMsg(null), 8000);
    } finally {
      setSynthBusy(false);
    }
  }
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

  // Safety net: a drag that ends or drops anywhere outside the section (or a
  // browser that doesn't fire dragleave reliably) would otherwise leave the
  // "Déposez des PDFs" overlay stuck covering the list. These window-level
  // listeners guarantee it always clears.
  useEffect(() => {
    const clear = () => setIsDragOver(false);
    window.addEventListener("dragend", clear, true);
    window.addEventListener("drop", clear, true);
    window.addEventListener("blur", clear);
    document.addEventListener("mouseleave", clear);
    return () => {
      window.removeEventListener("dragend", clear, true);
      window.removeEventListener("drop", clear, true);
      window.removeEventListener("blur", clear);
      document.removeEventListener("mouseleave", clear);
    };
  }, []);

  const columns = useMemo<ColumnDef<Candidate>[]>(
    () => [
      {
        id: "select",
        header: () => <SelectAllHeader />,
        enableSorting: false,
        size: 40,
        cell: ({ row }) => <SelectCell id={row.original.id} />,
      },
      {
        id: "name",
        header: "Nom",
        size: 240,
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
        size: 110,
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
        size: 200,
        accessorFn: latestTitle,
        cell: ({ row }) => {
          const t = row.original.work_history[0]?.job_title ?? row.original.seniority_level;
          return <span className="block truncate text-sm">{t ? t : <Missing />}</span>;
        },
      },
      {
        id: "experience",
        header: "Exp",
        size: 80,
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
        size: 150,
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
        size: 180,
        enableSorting: false,
        accessorFn: (c) => c.tags.map((t) => t.name).join(", "),
        cell: ({ row }) => <TagCell candidate={row.original} />,
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        size: 44,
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

  // While the preview pane is open the middle table is narrow, so drop the
  // lowest-priority columns. This is a transient, derived view state layered
  // on top of the user's persisted colVisible — it is NOT written to
  // localStorage, so the manual column toggles are untouched and the columns
  // reappear as soon as the preview closes.
  const previewOpen = selectedCandidateId != null;
  const visibleColumns = columns.filter((col) => {
    const id = col.id as string;
    if (id === "select" || id === "name" || id === "actions") return true;
    if (previewOpen && (id === "location" || id === "status")) return false;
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
  const orderedIdsKey = orderedIdsRef.current.join(",");
  useEffect(() => {
    setTableOrder(orderedIdsRef.current);
  }, [orderedIdsKey, setTableOrder]);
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
      onDragLeave={(e) => {
        // relatedTarget === null means the pointer left the window entirely;
        // also clear when leaving the section itself. (The old check only
        // handled the latter, so the overlay got stuck.)
        if (e.relatedTarget === null || e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={(e) => {
        setIsDragOver(false); // always clear, even for non-file drops
        if (!dragHasFiles(e)) return;
        e.preventDefault();
        void upload(e.dataTransfer.files);
      }}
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

        {/* Générer pour tous (IA) — backfill missing AI export fields */}
        <button
          type="button"
          onClick={() => void handleGenerateAll()}
          disabled={synthBusy}
          className="grid h-8 w-8 place-items-center rounded-xl border border-line/60 text-zinc-500 hover:bg-black/5 disabled:opacity-50 transition-colors"
          title="Générer les champs IA (diplôme, positionnement, description, compétences) pour tous les candidats qui en manquent"
        >
          {synthBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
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

      {synthMsg && (
        <div className="shrink-0 border-b border-line bg-brand-50 px-4 py-2 text-sm text-brand-800">
          {synthMsg}
        </div>
      )}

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

      {trashView && (
        <div className="flex shrink-0 items-center gap-2 border-b border-line bg-amber-50 px-4 py-2 text-sm text-amber-800">
          <Trash2 className="h-4 w-4 shrink-0" />
          Récemment supprimés — restaurez les candidats ou supprimez-les définitivement. La suppression depuis la liste est réversible.
        </div>
      )}

      <div className="min-h-0 overflow-y-auto overflow-x-hidden">
        <table className="w-full table-fixed text-sm">
          <colgroup>
            {table.getVisibleLeafColumns().map((col) => (
              <col key={col.id} style={{ width: `${col.getSize()}px` }} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10 bg-white/80 backdrop-blur-sm text-left text-xs uppercase tracking-wide text-zinc-400">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const isIconCol = h.column.id === "select" || h.column.id === "actions";
                  return (
                  <th
                    key={h.id}
                    className={`border-b border-line py-3 font-semibold ${
                      isIconCol ? "px-2 text-center" : "px-3"
                    }`}
                  >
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
                  );
                })}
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
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selSet.has(id)) selectCandidate(id);
                    setCtxMenu({ x: e.clientX, y: e.clientY, candidate: row.original });
                  }}
                  className={`group cursor-pointer border-b border-line/40 border-l-4 transition-colors ${
                    isSelected
                      ? isActive
                        ? "bg-brand-200/90 border-l-brand-600 ring-1 ring-inset ring-brand-300"
                        : "bg-brand-100 border-l-brand-500"
                      : isActive
                        ? "bg-brand-50 border-l-brand-400"
                        : "border-l-transparent hover:bg-black/[0.04]"
                  }`}
                >
                  {row.getVisibleCells().map((cell) => {
                    const colId = cell.column.id;
                    // Icon-only columns must not get `truncate` — its
                    // text-overflow:ellipsis renders a stray "…" next to the
                    // checkbox / row-menu in their narrow fixed-width cells.
                    const isIconCol = colId === "select" || colId === "actions";
                    return (
                      <td
                        key={cell.id}
                        className={
                          isIconCol
                            ? "overflow-hidden px-2 py-2.5 text-center align-middle"
                            : "truncate px-3 py-2.5 align-middle"
                        }
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    );
                  })}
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

      <BulkBar />

      {ctxMenu &&
        createPortal(
          <RowContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            candidate={ctxMenu.candidate}
            onClose={() => setCtxMenu(null)}
          />,
          document.body,
        )}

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

function TagManager({ candidateIds }: { candidateIds: string[] }) {
  const allTags = useCandidateStore((s) => s.allTags);
  const candidates = useCandidateStore((s) => s.candidates);
  const addTag = useCandidateStore((s) => s.addTag);
  const removeTag = useCandidateStore((s) => s.removeTag);
  const createTag = useCandidateStore((s) => s.createTag);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const byId = useMemo(() => new Map(candidates.map((c) => [c.id, c])), [candidates]);
  const targets = candidateIds
    .map((id) => byId.get(id))
    .filter((c): c is Candidate => Boolean(c));

  async function toggle(tagId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const allHave =
        targets.length > 0 && targets.every((c) => c.tags.some((t) => t.id === tagId));
      for (const c of targets) {
        const has = c.tags.some((t) => t.id === tagId);
        if (allHave && has) await removeTag(c.id, tagId);
        else if (!allHave && !has) await addTag(c.id, tagId);
      }
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    try {
      const colour = TAG_PALETTE[allTags.length % TAG_PALETTE.length];
      const tag = await createTag(n, colour);
      for (const id of candidateIds) await addTag(id, tag.id);
      setName("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col">
      <p className="px-2 pb-1 pt-0.5 text-[11px] font-medium uppercase tracking-wide text-zinc-400">
        Étiquettes{candidateIds.length > 1 ? ` · ${candidateIds.length} sélectionnés` : ""}
      </p>
      <div className="max-h-52 overflow-auto">
        {allTags.length === 0 && (
          <p className="px-2 py-2 text-xs text-zinc-400">Aucune étiquette — créez-en une ci-dessous.</p>
        )}
        {allTags.map((t) => {
          const cnt = targets.filter((c) => c.tags.some((x) => x.id === t.id)).length;
          const all = targets.length > 0 && cnt === targets.length;
          const some = cnt > 0 && !all;
          return (
            <button
              key={t.id}
              type="button"
              disabled={busy}
              onClick={() => void toggle(t.id)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50"
            >
              <span
                className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${
                  all
                    ? "border-brand-600 bg-brand-600 text-white"
                    : some
                      ? "border-brand-400 bg-brand-100"
                      : "border-zinc-300"
                }`}
              >
                {all && <Check className="h-3 w-3" />}
                {some && <span className="h-1.5 w-1.5 rounded-sm bg-brand-600" />}
              </span>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: t.colour }} />
              <span className="truncate">{t.name}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex items-center gap-1 border-t border-line/60 px-1 pt-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void create();
            }
          }}
          placeholder="Nouvelle étiquette…"
          className="h-7 w-full rounded-lg border border-line/60 bg-white px-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/30"
        />
        <button
          type="button"
          onClick={() => void create()}
          disabled={!name.trim() || busy}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-40"
          aria-label="Créer l'étiquette"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function TagPopover({
  candidateIds,
  align = "start",
  children,
}: {
  candidateIds: string[];
  align?: "start" | "center" | "end";
  children: ReactElement;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align={align}
          sideOffset={6}
          onClick={(e) => e.stopPropagation()}
          className="z-50 w-60 rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl p-2 shadow-float"
        >
          <TagManager candidateIds={candidateIds} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function TagCell({ candidate }: { candidate: Candidate }) {
  const toggleTagFilter = useCandidateStore((s) => s.toggleTagFilter);
  const fetchCandidates = useCandidateStore((s) => s.fetchCandidates);
  const tags = candidate.tags;
  const visible = tags.slice(0, 2);
  const extra = tags.length - 2;
  return (
    <div className="flex min-w-0 items-center gap-0.5 flex-nowrap overflow-hidden">
      {visible.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleTagFilter(t.id);
            void fetchCandidates();
          }}
          title="Filtrer par cette étiquette"
          className="max-w-[72px] shrink-0 truncate rounded-full px-1.5 py-0.5 text-xs font-medium hover:opacity-70 transition-opacity"
          style={{ backgroundColor: t.colour + "22", color: t.colour }}
        >
          {t.name}
        </button>
      ))}
      {extra > 0 && <span className="shrink-0 text-xs text-zinc-400">+{extra}</span>}
      <TagPopover candidateIds={[candidate.id]}>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          title="Gérer les étiquettes"
          className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-dashed border-zinc-300 text-zinc-400 hover:border-brand-500 hover:text-brand-600 transition-colors"
        >
          <Plus className="h-3 w-3" />
        </button>
      </TagPopover>
    </div>
  );
}

function SelectCell({ id }: { id: string }) {
  const selectedIds = useCandidateStore((s) => s.selectedIds);
  const toggleInSelection = useCandidateStore((s) => s.toggleInSelection);
  const checked = selectedIds.includes(id);
  return (
    <input
      type="checkbox"
      checked={checked}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onChange={() => toggleInSelection(id)}
      aria-label="Sélectionner ce candidat"
      className="h-4 w-4 cursor-pointer accent-brand-700 align-middle"
    />
  );
}

function SelectAllHeader() {
  const candidates = useCandidateStore((s) => s.candidates);
  const selectedIds = useCandidateStore((s) => s.selectedIds);
  const selectAll = useCandidateStore((s) => s.selectAll);
  const clearSelection = useCandidateStore((s) => s.clearSelection);
  const ref = useRef<HTMLInputElement>(null);

  const ids = candidates.map((c) => c.id);
  const selSet = new Set(selectedIds);
  const selectedCount = ids.filter((i) => selSet.has(i)).length;
  const allChecked = ids.length > 0 && selectedCount === ids.length;
  const some = selectedCount > 0 && !allChecked;

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={allChecked}
      onClick={(e) => e.stopPropagation()}
      onChange={() => (allChecked || some ? clearSelection() : selectAll(ids))}
      aria-label="Tout sélectionner"
      title="Tout sélectionner"
      className="h-4 w-4 cursor-pointer accent-brand-700 align-middle"
    />
  );
}

function RowContextMenu({
  x,
  y,
  candidate,
  onClose,
}: {
  x: number;
  y: number;
  candidate: Candidate;
  onClose: () => void;
}) {
  const selectCandidate = useCandidateStore((s) => s.selectCandidate);
  const openProfile = useCandidateStore((s) => s.openProfile);
  const patchCandidate = useCandidateStore((s) => s.patchCandidate);
  const deleteCandidate = useCandidateStore((s) => s.deleteCandidate);
  const restoreCandidate = useCandidateStore((s) => s.restoreCandidate);
  const purgeCandidate = useCandidateStore((s) => s.purgeCandidate);
  const trashView = useCandidateStore((s) => s.trashView);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    setPos({
      x: Math.min(x, window.innerWidth - w - 8),
      y: Math.min(y, window.innerHeight - h - 8),
    });
  }, [x, y]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);

  const run = (fn: () => void) => () => {
    fn();
    onClose();
  };

  const itemCls =
    "flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-zinc-50 focus:outline-none text-left";

  return (
    <div
      ref={ref}
      role="menu"
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 w-52 rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl py-1.5 shadow-float"
    >
      <button
        type="button"
        className={itemCls}
        onClick={run(() => {
          selectCandidate(candidate.id);
          openProfile();
        })}
      >
        <UserRound className="h-3.5 w-3.5 text-zinc-400" />
        Voir le profil
      </button>
      {candidate.duplicate_of && (
        <button
          type="button"
          className={itemCls}
          onClick={run(() => {
            selectCandidate(candidate.duplicate_of as string);
            openProfile();
          })}
        >
          <CopyCheck className="h-3.5 w-3.5 text-amber-600" />
          Ouvrir l'original
        </button>
      )}
      {candidate.needs_review && (
        <button
          type="button"
          className={itemCls}
          onClick={run(() => void patchCandidate(candidate.id, { needs_review: false } as Partial<Candidate>))}
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
          Marquer comme vérifié
        </button>
      )}
      {candidate.email && (
        <button
          type="button"
          className={itemCls}
          onClick={run(() => void navigator.clipboard.writeText(candidate.email!))}
        >
          <Copy className="h-3.5 w-3.5 text-zinc-400" />
          Copier l'e-mail
        </button>
      )}
      <div className="my-1 border-t border-line" />
      {trashView ? (
        <>
          <button
            type="button"
            className={itemCls + " text-zinc-700"}
            onClick={run(() => void restoreCandidate(candidate.id))}
          >
            <ArchiveRestore className="h-3.5 w-3.5 text-emerald-600" />
            Restaurer
          </button>
          <button
            type="button"
            className={itemCls + " text-signal-red hover:bg-red-50"}
            onClick={run(() => {
              if (
                window.confirm(
                  `Supprimer définitivement ${[candidate.first_name, candidate.last_name].filter(Boolean).join(" ") || "ce candidat"} ? Cette action est irréversible.`,
                )
              ) {
                void purgeCandidate(candidate.id);
              }
            })}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Supprimer définitivement
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className={itemCls + " text-zinc-600"}
            onClick={run(() => void patchCandidate(candidate.id, { status: "archived" } as Partial<Candidate>))}
          >
            <Archive className="h-3.5 w-3.5 text-zinc-400" />
            Archiver
          </button>
          <button
            type="button"
            className={itemCls + " text-signal-red hover:bg-red-50"}
            onClick={run(() => void deleteCandidate(candidate.id))}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Supprimer
          </button>
        </>
      )}
    </div>
  );
}

const DEFAULT_EXPORT_TITLE =
  "Sélection de Consultants Seniors – Programmes de Transformation SI & Métiers Bancaires";

function BulkBar() {
  const selectedIds = useCandidateStore((s) => s.selectedIds);
  const patchCandidate = useCandidateStore((s) => s.patchCandidate);
  const deleteCandidate = useCandidateStore((s) => s.deleteCandidate);
  const restoreCandidate = useCandidateStore((s) => s.restoreCandidate);
  const purgeCandidate = useCandidateStore((s) => s.purgeCandidate);
  const trashView = useCandidateStore((s) => s.trashView);
  const clearSelection = useCandidateStore((s) => s.clearSelection);
  const tableOrder = useCandidateStore((s) => s.tableOrder);
  const [busy, setBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportTitle, setExportTitle] = useState(DEFAULT_EXPORT_TITLE);
  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);

  async function doExport() {
    if (exporting) return;
    setExporting(true);
    setExportErr(null);
    try {
      const sel = new Set(selectedIds);
      const ordered = tableOrder.filter((id) => sel.has(id));
      const ids = ordered.length === sel.size ? ordered : [...selectedIds];
      const saved = await exportSelection(
        ids,
        exportTitle.trim() || DEFAULT_EXPORT_TITLE,
      );
      if (saved !== null) setExportOpen(false);
    } catch {
      setExportErr("Échec de l'export. Vérifiez la sélection et réessayez.");
    } finally {
      setExporting(false);
    }
  }

  if (selectedIds.length < 1) return null;
  const n = selectedIds.length;

  async function setStatus(status: string) {
    if (busy) return;
    setBusy(true);
    try {
      for (const id of [...selectedIds]) {
        await patchCandidate(id, { status } as Partial<Candidate>);
      }
    } finally {
      setBusy(false);
    }
  }

  async function deleteAll() {
    if (busy) return;
    setBusy(true);
    try {
      for (const id of [...selectedIds]) await deleteCandidate(id);
    } finally {
      setBusy(false);
    }
    clearSelection();
  }

  async function restoreAll() {
    if (busy) return;
    setBusy(true);
    try {
      for (const id of [...selectedIds]) await restoreCandidate(id);
    } finally {
      setBusy(false);
    }
    clearSelection();
  }

  async function purgeAll() {
    if (busy) return;
    if (!window.confirm(`Supprimer définitivement ${n} candidat${n > 1 ? "s" : ""} ? Action irréversible.`)) return;
    setBusy(true);
    try {
      for (const id of [...selectedIds]) await purgeCandidate(id);
    } finally {
      setBusy(false);
    }
    clearSelection();
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4">
      <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl px-2 py-1.5 shadow-float">
        <span className="px-2 text-sm font-semibold text-brand-700 tabular-nums">
          {n} sélectionné{n > 1 ? "s" : ""}
        </span>
        <span className="mx-1 h-5 w-px bg-line" />
        {trashView ? (
          <>
            <button
              type="button"
              onClick={() => void restoreAll()}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
            >
              <ArchiveRestore className="h-4 w-4 text-emerald-600" />
              Restaurer
            </button>
            <button
              type="button"
              onClick={() => void purgeAll()}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm text-signal-red hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              Supprimer définitivement
            </button>
          </>
        ) : (
          <>
            <TagPopover candidateIds={selectedIds} align="center">
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
              >
                <Tag className="h-4 w-4 text-zinc-500" />
                Étiquettes
              </button>
            </TagPopover>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
                >
                  <CheckCircle2 className="h-4 w-4 text-zinc-500" />
                  Statut
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="center"
                  sideOffset={6}
                  className="z-50 w-44 rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl py-1.5 shadow-float"
                >
                  {ALL_STATUSES.map((st) => {
                    const cfg = STATUS_CONFIG[st] ?? STATUS_CONFIG.new;
                    return (
                      <DropdownMenu.Item
                        key={st}
                        disabled={busy}
                        onSelect={() => void setStatus(st)}
                        className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-zinc-50 focus:outline-none"
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
                        {cfg.label}
                      </DropdownMenu.Item>
                    );
                  })}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <button
              type="button"
              onClick={() => void setStatus("archived")}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
            >
              <Archive className="h-4 w-4 text-zinc-500" />
              Archiver
            </button>
            <button
              type="button"
              onClick={() => void deleteAll()}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm text-signal-red hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              Supprimer
            </button>
            <span className="mx-1 h-5 w-px bg-line" />
            <button
              type="button"
              onClick={() => {
                setExportErr(null);
                setExportOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50"
              title="Exporter la sélection (Excel + CSV)"
            >
              <Download className="h-4 w-4" />
              Exporter
            </button>
          </>
        )}
        <span className="mx-1 h-5 w-px bg-line" />
        <button
          type="button"
          onClick={clearSelection}
          title="Effacer la sélection (Échap)"
          className="grid h-7 w-7 place-items-center rounded-xl text-zinc-500 hover:bg-zinc-100"
          aria-label="Effacer la sélection"
        >
          <X className="h-4 w-4" />
        </button>
        {busy && <Loader2 className="mx-1 h-4 w-4 animate-spin text-brand-500" />}
      </div>

      <Dialog.Root open={exportOpen} onOpenChange={setExportOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/20 backdrop-blur-md" />
          <Dialog.Content className="pointer-events-auto fixed left-1/2 top-[22%] z-50 w-full max-w-lg -translate-x-1/2 rounded-3xl border border-line/50 bg-white/95 backdrop-blur-3xl p-5 shadow-float focus:outline-none">
            <div className="mb-3 flex items-center justify-between">
              <Dialog.Title className="text-sm font-semibold">
                Exporter {selectedIds.length} candidat{selectedIds.length > 1 ? "s" : ""}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="grid h-7 w-7 place-items-center text-zinc-500 hover:text-zinc-800"
                  aria-label="Fermer"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-600">
              Titre du document (cellule C3)
            </label>
            <textarea
              value={exportTitle}
              onChange={(e) => setExportTitle(e.target.value)}
              rows={2}
              autoFocus
              className="selectable w-full resize-none rounded-xl border border-line/60 bg-white/80 px-3 py-2.5 text-sm focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500/30 transition-all"
            />
            <p className="mt-2 text-xs text-zinc-500">
              Un fichier Excel (.xlsx) et un CSV seront générés, classés dans l'ordre du tableau.
            </p>
            {exportErr && (
              <p className="mt-2 text-xs text-signal-red">{exportErr}</p>
            )}
            <div className="mt-4 flex items-center justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="h-9 rounded-xl border border-line px-4 text-sm text-zinc-600 hover:bg-zinc-50 transition-colors"
                >
                  Annuler
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={() => void doExport()}
                disabled={exporting}
                className="flex h-9 items-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-50 transition-colors"
              >
                {exporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                {exporting ? "Génération…" : "Exporter"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
