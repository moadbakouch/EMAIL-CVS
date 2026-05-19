import * as Dialog from "@radix-ui/react-dialog";
import {
  Briefcase,
  Download,
  GraduationCap,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { restartWorkers, spotlightSearch, triggerIndexing } from "../lib/api";
import type { SpotlightResult } from "../lib/types";
import { useCandidateStore } from "../stores/useCandidateStore";

interface Action {
  id: string;
  label: string;
  description?: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
}

function matches(text: string, q: string): boolean {
  return text.toLowerCase().includes(q.toLowerCase());
}

const EMPTY: SpotlightResult = { candidats: [], postes: [], competences: [], parcours: [] };

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const selectCandidate = useCandidateStore((s) => s.selectCandidate);
  const resetFilters = useCandidateStore((s) => s.resetFilters);
  const exportCurrent = useCandidateStore((s) => s.exportCurrent);
  const refreshAfterIndexing = useCandidateStore((s) => s.refreshAfterIndexing);
  const toggleRole = useCandidateStore((s) => s.toggleRole);
  const toggleSkill = useCandidateStore((s) => s.toggleSkill);
  const setSearchQuery = useCandidateStore((s) => s.setSearchQuery);
  const fetchCandidates = useCandidateStore((s) => s.fetchCandidates);

  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<SpotlightResult>(EMPTY);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      setResult(EMPTY);
    }
  }, [open]);

  // Debounced backend Spotlight query.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = query.trim();
    if (!q) {
      setResult(EMPTY);
      setSearching(false);
      return;
    }
    setSearching(true);
    debounceRef.current = setTimeout(() => {
      spotlightSearch(q, 20)
        .then((r) => setResult(r))
        .catch(() => setResult(EMPTY))
        .finally(() => setSearching(false));
    }, 150);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  const actions: Action[] = useMemo(
    () => [
      {
        id: "reset-filters",
        label: "Réinitialiser les filtres",
        description: "Effacer tous les filtres actifs",
        icon: <RotateCcw className="h-4 w-4" />,
        run: () => {
          resetFilters();
          onClose();
        },
      },
      {
        id: "export",
        label: "Exporter en CSV",
        description: "Télécharger la liste actuelle",
        icon: <Download className="h-4 w-4" />,
        run: async () => {
          await exportCurrent();
          onClose();
        },
      },
      {
        id: "scan",
        label: "Scanner le dossier",
        description: "Mettre en file d'attente les CVs non indexés",
        icon: scanning ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <RefreshCw className="h-4 w-4" />
        ),
        run: async () => {
          setScanning(true);
          try {
            const { queued } = await triggerIndexing();
            if (queued > 0) {
              void restartWorkers().catch((err: unknown) => {
                console.warn("Worker restart failed after command palette scan:", err);
              });
            }
            refreshAfterIndexing();
          } finally {
            setScanning(false);
          }
          onClose();
        },
      },
    ],
    [resetFilters, exportCurrent, onClose, scanning, refreshAfterIndexing],
  );

  const filteredActions = useMemo(
    () =>
      query
        ? actions.filter((a) => matches(a.label + " " + (a.description ?? ""), query))
        : actions,
    [actions, query],
  );

  // Flat item list for keyboard navigation, in display order.
  type Item =
    | { kind: "action"; action: Action }
    | { kind: "candidate"; id: string; primary: string; secondary: string }
    | { kind: "facet"; facet: "poste" | "competence" | "parcours"; value: string; count: number };

  const items: Item[] = useMemo(() => {
    const out: Item[] = filteredActions.map((a) => ({ kind: "action", action: a }));
    for (const c of result.candidats) {
      out.push({
        kind: "candidate",
        id: c.id,
        primary: c.name,
        secondary: [c.title, c.location].filter(Boolean).join(" · ") || c.snippet,
      });
    }
    for (const p of result.postes)
      out.push({ kind: "facet", facet: "poste", value: p.value, count: p.count });
    for (const s of result.competences)
      out.push({ kind: "facet", facet: "competence", value: s.value, count: s.count });
    for (const pc of result.parcours)
      out.push({ kind: "facet", facet: "parcours", value: pc.value, count: pc.count });
    return out;
  }, [filteredActions, result]);

  useEffect(() => {
    setActive(0);
  }, [items.length]);

  async function runItem(item: Item) {
    if (item.kind === "action") {
      await item.action.run();
      return;
    }
    if (item.kind === "candidate") {
      selectCandidate(item.id);
      onClose();
      return;
    }
    // Facet → apply the matching filter, then refresh the list.
    if (item.facet === "poste") {
      toggleRole(item.value);
      void fetchCandidates();
    } else if (item.facet === "competence") {
      toggleSkill(item.value);
      void fetchCandidates();
    } else {
      setSearchQuery(item.value);
    }
    onClose();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((n) => Math.min(n + 1, items.length - 1));
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((n) => Math.max(n - 1, 0));
    }
    if (e.key === "Enter" && items[active]) {
      void runItem(items[active]);
    }
  }

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-active="true"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [active]);

  let cursor = filteredActions.length;
  const candStart = cursor;
  cursor += result.candidats.length;
  const posteStart = cursor;
  cursor += result.postes.length;
  const compStart = cursor;
  cursor += result.competences.length;
  const parcoursStart = cursor;

  function rowClass(idx: number): string {
    return `flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
      active === idx ? "bg-brand-50 text-brand-700" : "text-zinc-700 hover:bg-zinc-50"
    }`;
  }

  const SectionLabel = ({ children }: { children: React.ReactNode }) => (
    <p className="mt-1 border-t border-line px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-400 first:mt-0 first:border-t-0">
      {children}
    </p>
  );

  return (
    <Dialog.Root open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/20 backdrop-blur-md" />
        <Dialog.Content
          className="fixed left-1/2 top-[15%] z-50 w-full max-w-xl -translate-x-1/2 rounded-3xl border border-line/50 bg-white/90 backdrop-blur-3xl shadow-float focus:outline-none overflow-hidden"
          onKeyDown={onKeyDown}
        >
          <Dialog.Title className="sr-only">Recherche Spotlight</Dialog.Title>
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            {searching ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-400" />
            ) : (
              <Search className="h-4 w-4 shrink-0 text-zinc-400" />
            )}
            <input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher : nom, poste, compétence, parcours…"
              className="flex-1 bg-transparent text-sm focus:outline-none placeholder-zinc-400"
            />
            <kbd className="shrink-0 rounded border border-line px-1.5 py-0.5 text-xs text-zinc-400">
              Esc
            </kbd>
          </div>

          <div ref={listRef} className="max-h-[28rem] overflow-y-auto py-1">
            {items.length === 0 && (
              <p className="px-4 py-6 text-center text-sm text-zinc-500">
                {query ? "Aucun résultat" : "Tapez pour rechercher"}
              </p>
            )}

            {filteredActions.length > 0 && <SectionLabel>Actions</SectionLabel>}
            {filteredActions.map((action, i) => (
              <button
                key={action.id}
                type="button"
                data-active={active === i}
                onClick={() => void action.run()}
                onMouseEnter={() => setActive(i)}
                className={rowClass(i)}
              >
                <span className={active === i ? "text-brand-600" : "text-zinc-400"}>
                  {action.icon}
                </span>
                <div>
                  <div className="font-medium">{action.label}</div>
                  {action.description && (
                    <div className="text-xs text-zinc-500">{action.description}</div>
                  )}
                </div>
              </button>
            ))}

            {result.candidats.length > 0 && <SectionLabel>Candidats</SectionLabel>}
            {result.candidats.map((c, i) => {
              const idx = candStart + i;
              return (
                <button
                  key={c.id}
                  type="button"
                  data-active={active === idx}
                  onClick={() => {
                    selectCandidate(c.id);
                    onClose();
                  }}
                  onMouseEnter={() => setActive(idx)}
                  className={rowClass(idx)}
                >
                  <UserRound
                    className={`h-4 w-4 shrink-0 ${active === idx ? "text-brand-600" : "text-zinc-400"}`}
                  />
                  <div className="min-w-0">
                    <div className="truncate font-medium">{c.name}</div>
                    <div className="truncate text-xs text-zinc-500">
                      {[c.title, c.location].filter(Boolean).join(" · ") || c.snippet}
                    </div>
                  </div>
                </button>
              );
            })}

            {result.postes.length > 0 && <SectionLabel>Postes</SectionLabel>}
            {result.postes.map((p, i) => {
              const idx = posteStart + i;
              return (
                <button
                  key={`poste-${p.value}`}
                  type="button"
                  data-active={active === idx}
                  onClick={() => void runItem({ kind: "facet", facet: "poste", value: p.value, count: p.count })}
                  onMouseEnter={() => setActive(idx)}
                  className={rowClass(idx)}
                >
                  <Briefcase
                    className={`h-4 w-4 shrink-0 ${active === idx ? "text-brand-600" : "text-zinc-400"}`}
                  />
                  <div className="flex-1 truncate">
                    Filtrer le poste : <span className="font-medium">{p.value}</span>
                  </div>
                  <span className="text-xs text-zinc-400">{p.count}</span>
                </button>
              );
            })}

            {result.competences.length > 0 && <SectionLabel>Compétences</SectionLabel>}
            {result.competences.map((s, i) => {
              const idx = compStart + i;
              return (
                <button
                  key={`comp-${s.value}`}
                  type="button"
                  data-active={active === idx}
                  onClick={() => void runItem({ kind: "facet", facet: "competence", value: s.value, count: s.count })}
                  onMouseEnter={() => setActive(idx)}
                  className={rowClass(idx)}
                >
                  <Sparkles
                    className={`h-4 w-4 shrink-0 ${active === idx ? "text-brand-600" : "text-zinc-400"}`}
                  />
                  <div className="flex-1 truncate">
                    Filtrer la compétence : <span className="font-medium">{s.value}</span>
                  </div>
                  <span className="text-xs text-zinc-400">{s.count}</span>
                </button>
              );
            })}

            {result.parcours.length > 0 && <SectionLabel>Parcours</SectionLabel>}
            {result.parcours.map((pc, i) => {
              const idx = parcoursStart + i;
              return (
                <button
                  key={`parc-${pc.value}`}
                  type="button"
                  data-active={active === idx}
                  onClick={() => void runItem({ kind: "facet", facet: "parcours", value: pc.value, count: pc.count })}
                  onMouseEnter={() => setActive(idx)}
                  className={rowClass(idx)}
                >
                  <GraduationCap
                    className={`h-4 w-4 shrink-0 ${active === idx ? "text-brand-600" : "text-zinc-400"}`}
                  />
                  <div className="flex-1 truncate">
                    Rechercher l'entreprise : <span className="font-medium">{pc.value}</span>
                  </div>
                  <span className="text-xs text-zinc-400">{pc.count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-xs text-zinc-400">
            <span>
              <kbd className="rounded border border-line px-1">↑↓</kbd> naviguer
            </span>
            <span>
              <kbd className="rounded border border-line px-1">↵</kbd> sélectionner
            </span>
            <span>
              <kbd className="rounded border border-line px-1">Esc</kbd> fermer
            </span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
